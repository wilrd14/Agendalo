"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Download, FileText, Lock, Search } from "lucide-react";
import { formatMoney } from "@/lib/money";
import type { BusinessPlan } from "@/lib/plans";

export interface PaymentRow {
  id: string;
  amount: number;
  currency: string;
  method: "paypal" | "transfer";
  status: string;
  paypal_transaction_id: string | null;
  /** True when this payment was a deposit, not the full service price (QA-7). */
  is_deposit: boolean;
  created_at: string;
  appointment_id: string | null;
  appointments: {
    start_time: string;
    date: string;
    services: { name: string } | null;
  } | null;
}

export interface PaymentStats {
  total: number;
  completedCount: number;
  pendingCount: number;
  count: number;
}

/** Estado como marca + palabra: la forma distingue, el color solo señala lo fallido. */
const statusConfig: Record<
  string,
  { label: string; dot: string; text: string }
> = {
  completed: { label: "Completado", dot: "bg-foreground", text: "text-foreground" },
  pending: { label: "Pendiente", dot: "border-2 border-foreground bg-transparent", text: "text-foreground" },
  failed: { label: "Fallido", dot: "bg-destructive", text: "text-destructive" },
  refunded: { label: "Reembolsado", dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
};

const methodLabel: Record<string, string> = {
  paypal: "PayPal",
  transfer: "Transferencia",
};

export default function PaymentsList({
  payments,
  stats,
  defaultCurrency,
  plan,
}: {
  payments: PaymentRow[];
  stats: PaymentStats;
  defaultCurrency: string;
  plan: BusinessPlan;
}) {
  const isPro = plan === "pro";
  const [filter, setFilter] = useState<"all" | string>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (filter !== "all" && p.status !== filter) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        p.paypal_transaction_id?.toLowerCase().includes(q) ||
        p.appointments?.services?.name?.toLowerCase().includes(q) ||
        format(new Date(p.created_at), "dd/MM/yyyy").includes(q)
      );
    });
  }, [payments, filter, search]);

  const currency = payments[0]?.currency ?? defaultCurrency;

  const buildExportRows = () =>
    filtered.map((p) => ({
      service: p.appointments?.services?.name ?? "—",
      date: format(new Date(p.created_at), "d 'de' MMMM, yyyy", { locale: es }),
      amount: `${Number(p.amount).toFixed(2)} ${p.currency}`,
      type: p.is_deposit ? "Depósito" : "Pago completo",
      method: methodLabel[p.method] ?? p.method,
      status: statusConfig[p.status]?.label ?? p.status,
      reference: p.paypal_transaction_id ?? "—",
    }));

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const escapeCsvField = (value: string) => {
    if (/[",\n]/.test(value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  };

  const exportCsv = () => {
    if (!isPro) return;
    const rows = buildExportRows();
    const headers = ["Servicio", "Fecha", "Monto", "Tipo", "Método", "Estado", "Referencia"];
    const lines = [
      headers.join(","),
      ...rows.map((r) =>
        [r.service, r.date, r.amount, r.type, r.method, r.status, r.reference]
          .map((field) => escapeCsvField(String(field)))
          .join(",")
      ),
    ];
    const csvContent = "﻿" + lines.join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const filename = `agendalo-pagos-${format(new Date(), "yyyy-MM-dd")}.csv`;
    downloadBlob(blob, filename);
  };

  const exportPdf = async () => {
    if (!isPro) return;
    const [{ default: jsPDF }, { autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text("Reporte de pagos — Agendalo", 14, 18);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      `Generado el ${format(new Date(), "d 'de' MMMM, yyyy", { locale: es })}`,
      14,
      25
    );

    const rows = buildExportRows();
    autoTable(doc, {
      startY: 32,
      head: [["Servicio", "Fecha", "Monto", "Tipo", "Método", "Estado", "Referencia"]],
      body: rows.map((r) => [r.service, r.date, r.amount, r.type, r.method, r.status, r.reference]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [20, 20, 20] },
    });

    const filename = `agendalo-pagos-${format(new Date(), "yyyy-MM-dd")}.pdf`;
    doc.save(filename);
  };

  const proHint = "Los reportes exportables son una función del plan Pro";

  return (
    <div className="space-y-8">
      {/* Cifras: una franja dividida, el ingreso cobrado es el dato que importa */}
      <dl className="grid grid-cols-2 border-y border-foreground bg-card md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="col-span-2 border-b border-border px-4 py-4 md:col-span-1 md:border-b-0 md:border-r">
          <dt className="text-sm text-muted-foreground">Ingresos cobrados</dt>
          <dd className="mt-1 font-display text-4xl tabular sm:text-5xl">
            <span className="marker">{formatMoney(stats.total, currency)}</span>
          </dd>
        </div>
        <div className="border-r border-border px-4 py-4">
          <dt className="text-sm text-muted-foreground">Completados</dt>
          <dd className="mt-1 text-2xl font-bold tabular">{stats.completedCount}</dd>
        </div>
        <div className="px-4 py-4 md:border-r md:border-border">
          <dt className="text-sm text-muted-foreground">Pendientes</dt>
          <dd className="mt-1 text-2xl font-bold tabular">{stats.pendingCount}</dd>
        </div>
        <div className="col-span-2 border-t border-border px-4 py-4 md:col-span-1 md:border-t-0">
          <dt className="text-sm text-muted-foreground">Registros</dt>
          <dd className="mt-1 text-2xl font-bold tabular">{stats.count}</dd>
        </div>
      </dl>

      <section aria-labelledby="payments-history-title" className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <h2 id="payments-history-title" className="text-lg font-bold">
            Historial de pagos
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={exportCsv}
              disabled={!isPro || filtered.length === 0}
              title={!isPro ? proHint : undefined}
            >
              {!isPro ? <Lock className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              Exportar CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={exportPdf}
              disabled={!isPro || filtered.length === 0}
              title={!isPro ? proHint : undefined}
            >
              {!isPro ? <Lock className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
              Exportar PDF
            </Button>
          </div>
        </div>

        {!isPro && (
          <p className="text-sm text-muted-foreground">
            Exportar reportes en PDF y CSV es una función del plan Pro.{" "}
            <Link href="/billing" className="font-semibold text-foreground underline">
              Ver plan Pro
            </Link>
          </p>
        )}

        {/* Filtros */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div
            role="group"
            aria-label="Filtrar por estado"
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0 md:pb-0"
          >
            <Button
              size="sm"
              variant={filter === "all" ? "default" : "outline"}
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
            >
              Todos
            </Button>
            {Object.entries(statusConfig).map(([key, cfg]) => (
              <Button
                key={key}
                size="sm"
                variant={filter === key ? "default" : "outline"}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {cfg.label}
              </Button>
            ))}
          </div>
          <div className="relative md:w-72">
            <label htmlFor="payments-search" className="sr-only">
              Buscar pagos
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="payments-search"
              className="pl-9"
              placeholder="Buscar por servicio, transacción o fecha..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="border border-dashed border-input bg-card px-6 py-10 text-center">
            <p className="text-[15px] text-foreground">No hay pagos registrados.</p>
            <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted-foreground">
              Marca una cita como completada y usa el botón Registrar pago
              desde la sección Citas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto bg-card">
            <table className="w-full min-w-[760px] text-sm">
              <caption className="sr-only">
                {filtered.length} pagos{filter !== "all" ? `, filtrados por ${statusConfig[filter]?.label ?? filter}` : ""}
              </caption>
              <thead>
                <tr className="border-b border-foreground text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 font-normal">Servicio</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-normal">Fecha</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-normal">Monto</th>
                  <th scope="col" className="px-4 py-2.5 font-normal">Tipo</th>
                  <th scope="col" className="px-4 py-2.5 font-normal">Método</th>
                  <th scope="col" className="px-4 py-2.5 font-normal">Estado</th>
                  <th scope="col" className="px-4 py-2.5 font-normal">Referencia</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const st = statusConfig[p.status];
                  return (
                    <tr key={p.id} className="border-b border-border last:border-0">
                      <td className="max-w-[16rem] truncate px-4 py-3 font-semibold text-foreground">
                        {p.appointments?.services?.name ?? <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-muted-foreground tabular">
                        {format(new Date(p.created_at), "dd/MM/yyyy")}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-foreground tabular">
                        {formatMoney(p.amount, p.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.is_deposit ? (
                          <Badge variant="outline" className="border-foreground text-foreground">
                            Depósito
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">Pago completo</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                        {methodLabel[p.method] ?? p.method}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 ${st?.text ?? "text-foreground"}`}>
                          <span aria-hidden="true" className={`size-2 flex-none ${st?.dot ?? "bg-muted-foreground"}`} />
                          {st?.label ?? p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                        {p.paypal_transaction_id ? (
                          <span title={p.paypal_transaction_id} className="block max-w-[10rem] truncate">
                            {p.paypal_transaction_id}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
