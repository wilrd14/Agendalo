"use client";

import Link from "next/link";
import { SITE_HOST } from "@/lib/utils";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useEffect, useState } from "react";
import { User } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  Briefcase,
  Users,
  CalendarDays,
  Contact,
  CalendarRange,
  Wallet,
  CreditCard,
  Settings,
  LogOut,
  ExternalLink,
  Menu,
} from "lucide-react";

const navSections = [
  {
    label: "General",
    items: [
      { href: "/overview", label: "Inicio", icon: LayoutDashboard },
      { href: "/calendar", label: "Calendario", icon: CalendarRange },
      { href: "/appointments", label: "Citas", icon: CalendarDays },
    ],
  },
  {
    label: "Negocio",
    items: [
      { href: "/services", label: "Servicios", icon: Briefcase },
      { href: "/employees", label: "Empleados", icon: Users },
      { href: "/clients", label: "Clientes", icon: Contact },
    ],
  },
  {
    label: "Cuenta",
    items: [
      { href: "/payments", label: "Pagos", icon: Wallet },
      { href: "/billing", label: "Facturación", icon: CreditCard },
      { href: "/settings", label: "Configuración", icon: Settings },
    ],
  },
];

interface Business {
  id: string;
  name: string;
  slug: string;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const supabase = createClient();

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      if (user) {
        const { data } = await supabase
          .from("businesses")
          .select("id, name, slug")
          .eq("owner_id", user.id)
          .maybeSingle();
        setBusiness(data);
      }
    }
    load();
  }, [supabase]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const nav = (onNavigate?: () => void) => (
    <>
      <nav aria-label="Secciones del panel" className="flex-1 overflow-y-auto px-3 py-6 space-y-6">
        {navSections.map((section) => (
          <ul key={section.label} aria-label={section.label} className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 text-[15px] transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={active ? 2.5 : 2} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </nav>

      <div className="p-3 space-y-3">
        {business ? (
          <Link
            href={`/${business.slug}`}
            target="_blank"
            className="flex items-center justify-between gap-2 px-3 py-3 bg-sidebar-accent text-sm text-sidebar-foreground hover:bg-[#303030] transition-colors"
          >
            <span className="min-w-0">
              <span className="block text-xs text-sidebar-foreground/60">Tu página de reservas</span>
              <span className="block truncate">{SITE_HOST}/{business.slug}</span>
            </span>
            <ExternalLink className="h-4 w-4 shrink-0" />
          </Link>
        ) : (
          <div className="p-3 bg-sidebar-accent">
            <p className="text-sm text-sidebar-foreground mb-3">
              Aún no has configurado tu negocio
            </p>
            <Link href="/onboarding" className={buttonVariants({ size: "sm", className: "w-full" })}>
              Configurar negocio
            </Link>
          </div>
        )}
        {user && (
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-sm text-sidebar-foreground/70 truncate">{user.email}</span>
            <button
              type="button"
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              onClick={handleLogout}
              className="inline-flex size-9 shrink-0 items-center justify-center text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </>
  );

  const wordmark = (
    <Link href="/overview" className="font-display text-3xl text-sidebar-foreground">
      Agendalo
    </Link>
  );

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden lg:flex w-64 shrink-0 bg-sidebar text-sidebar-foreground flex-col sticky top-0 h-screen">
        <div className="h-20 flex items-end px-6 pb-2">{wordmark}</div>
        {nav()}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-40 flex h-14 items-center justify-between bg-sidebar px-4">
          {wordmark}
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              render={
                <button
                  type="button"
                  aria-label="Abrir menú"
                  className="inline-flex size-10 items-center justify-center text-sidebar-foreground"
                />
              }
            >
              <Menu className="h-5 w-5" />
            </SheetTrigger>
            <SheetContent side="left" className="bg-sidebar text-sidebar-foreground border-0 p-0 gap-0 w-72">
              <SheetTitle className="sr-only">Menú</SheetTitle>
              <div className="h-14 flex items-center px-6">{wordmark}</div>
              {nav(() => setMenuOpen(false))}
            </SheetContent>
          </Sheet>
        </header>
        <main className="flex-1 min-w-0 px-4 py-6 sm:px-6 md:px-10 md:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
