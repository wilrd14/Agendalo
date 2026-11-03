"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";

interface ClientSummary {
  client_id: string;
  full_name: string;
  email: string;
  appointment_count: number;
  completed_count: number;
  last_appointment: string | null;
  phone: string | null;
}

function formatDate(date: string | null) {
  if (!date) return null;
  return format(new Date(date + "T00:00:00"), "d MMM yyyy", { locale: es });
}

const dash = <span className="text-muted-foreground">—</span>;

export default function ClientsList({
  clients,
  publicUrl,
}: {
  clients: ClientSummary[];
  /** Ruta de la página pública de reservas, para el estado vacío. */
  publicUrl?: string;
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search) return clients;
    const q = search.toLowerCase();
    return clients.filter(
      (c) =>
        c.full_name?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q)
    );
  }, [clients, search]);

  if (clients.length === 0) {
    return (
      <div className="bg-card px-6 py-10">
        <p className="font-display text-4xl">Aún no tienes clientes</p>
        <p className="mt-3 max-w-prose text-sm text-muted-foreground">
          Cada persona que reserve desde tu página aparecerá aquí, con sus
          citas y la fecha de su última visita.
        </p>
        <Link
          href={publicUrl ?? "/overview"}
          target={publicUrl ? "_blank" : undefined}
          className="mt-5 inline-block text-sm font-semibold underline"
        >
          {publicUrl ? "Abrir mi página de reservas" : "Volver al inicio"}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-80">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Buscar cliente"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente..."
            className="pl-9"
          />
        </div>
        <p className="text-sm text-muted-foreground tabular" aria-live="polite">
          {search
            ? `${filtered.length} de ${clients.length} clientes`
            : clients.length === 1
              ? "1 cliente"
              : `${clients.length} clientes`}
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-card px-6 py-8">
          <p className="font-semibold">
            No hay clientes que coincidan con tu búsqueda.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Busca por nombre o correo.
          </p>
          <Button variant="outline" className="mt-5" onClick={() => setSearch("")}>
            Borrar búsqueda
          </Button>
        </div>
      ) : (
        <>
          {/* Escritorio y tableta: tabla */}
          <div className="hidden bg-card md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-foreground text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-4 py-3 font-medium">Cliente</th>
                  <th scope="col" className="px-4 py-3 font-medium">Teléfono</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Citas</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Completadas</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Última cita</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((client) => (
                  <tr key={client.client_id}>
                    <td className="max-w-0 w-[40%] px-4 py-3">
                      <span className="block truncate font-semibold text-foreground">
                        {client.full_name}
                      </span>
                      <span className="block truncate text-muted-foreground">
                        {client.email || "Sin correo"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 tabular">
                      {client.phone ? (
                        <a href={`tel:${client.phone}`} className="hover:underline">
                          {client.phone}
                        </a>
                      ) : (
                        dash
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular">
                      {client.appointment_count}
                    </td>
                    <td className="px-4 py-3 text-right tabular">
                      {client.completed_count}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular">
                      {formatDate(client.last_appointment) ?? dash}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Teléfono: lista de dos líneas */}
          <ul className="divide-y divide-border bg-card md:hidden">
            {filtered.map((client) => (
              <li key={client.client_id} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-semibold">
                    {client.full_name}
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular">
                    {client.appointment_count === 1
                      ? "1 cita"
                      : `${client.appointment_count} citas`}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">
                  {client.email || "Sin correo"}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground tabular">
                  {client.phone ? (
                    <a href={`tel:${client.phone}`} className="text-foreground underline">
                      {client.phone}
                    </a>
                  ) : (
                    "Sin teléfono"
                  )}
                  {" · "}
                  {client.completed_count} completadas
                  {client.last_appointment &&
                    ` · última ${formatDate(client.last_appointment)}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
