"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { SignOutDialog } from "@/components/sign-out-dialog";
import { useTheme } from "next-themes";
import {
  BookOpen,
  Building2,
  CalendarDays,
  ChevronRight,
  CreditCard,
  Headset,
  LogOut,
  MessageCircle,
  Moon,
  ShieldCheck,
  UserCircle,
  Volume2,
  X,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";
import { Switch } from "./ui/switch";
import { UserAvatar } from "./user-avatar";
import { PlanBadge } from "./billing/plan-badge";
import { useCan } from "@/hooks/use-can";
import { usePlan } from "@/hooks/use-plan";
import { openChat } from "./chat/chat-open";
import { chatSoundEnabled, setChatSoundEnabled } from "@/lib/chat-sound";
import { switchTheme } from "@/lib/theme-switch";
import { cn } from "@/lib/utils";
import { APP_VERSION_LABEL } from "@/lib/app-version";

// Panel de "Mi cuenta" en celular: sale por la derecha al tocar el avatar.
// Pocas opciones, agrupadas y grandes para el dedo (no un menu apretado).

// Logo de la agencia (se pide una vez por sesion de la pagina, al abrir el panel)
let logoCache: Promise<string | null> | null = null;
function loadAgencyLogo(): Promise<string | null> {
  logoCache ??= fetch("/api/tenant/branding")
    .then((r) => (r.ok ? (r.json() as Promise<{ logoUrl?: string | null }>) : null))
    .then((d) => d?.logoUrl ?? null)
    .catch(() => {
      logoCache = null; // reintenta la proxima vez
      return null;
    });
  return logoCache;
}

export function AccountSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: session } = useSession();
  const user = session?.user as
    | {
        name?: string;
        email?: string;
        avatar?: string;
        tenantName?: string;
        platformAdmin?: boolean;
      }
    | undefined;
  const { theme, setTheme } = useTheme();
  const can = useCan();
  const { plan } = usePlan();
  const [sound, setSound] = useState(true);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [logoShown, setLogoShown] = useState(false);
  useEffect(() => setSound(chatSoundEnabled()), [open]);
  useEffect(() => {
    if (!open || logo) return;
    let alive = true;
    void loadAgencyLogo().then((url) => alive && setLogo(url));
    return () => {
      alive = false;
    };
  }, [open, logo]);

  const close = () => onOpenChange(false);
  const name = user?.name || user?.email || "";
  const isDark = theme === "dark";

  const tiles = [
    { href: "/profile", icon: UserCircle, label: "Mi perfil", show: true },
    {
      href: "/cuenta",
      icon: CreditCard,
      label: "Mi plan",
      show: can("configuracion"),
    },
    {
      href: "/calendar",
      icon: CalendarDays,
      label: "Calendario",
      show: can("ventas"),
    },
    { href: "/chat", icon: MessageCircle, label: "Chat", show: true },
  ].filter((t) => t.show);

  const row =
    "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium hover:bg-muted active:bg-muted";

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex w-[86vw] max-w-sm flex-col gap-0 p-0 [&>button]:hidden"
          style={{
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
          }}
        >
          <SheetTitle className="sr-only">Mi cuenta</SheetTitle>

          {/* Quien soy */}
          <div className="relative isolate overflow-hidden border-b bg-gradient-to-br from-blue-500/10 via-transparent to-cyan-500/10 px-5 pb-5 pt-6">
            {/* Logo de la agencia de fondo, suave (solo si tiene) */}
            {logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logo}
                alt=""
                aria-hidden
                onLoad={() => setLogoShown(true)}
                onError={() => setLogoShown(false)}
                className={cn(
                  "pointer-events-none absolute -right-6 top-1/2 -z-10 h-40 w-40 -translate-y-1/2 select-none object-contain transition-opacity duration-500",
                  logoShown ? "opacity-[0.13] dark:opacity-20" : "opacity-0"
                )}
              />
            )}
            <button
              type="button"
              onClick={close}
              aria-label="Cerrar"
              className="absolute right-3 top-3 rounded-full p-2 text-muted-foreground hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
            <UserAvatar
              name={name}
              src={user?.avatar}
              className="h-16 w-16 text-lg"
            />
            <p className="mt-3 truncate text-lg font-semibold">{name}</p>
            <p className="truncate text-sm text-muted-foreground">
              {user?.email}
            </p>
            <div className="mt-2 flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{user?.tenantName}</span>
              {plan && (
                <PlanBadge
                  name={plan.name}
                  badgeStyle={plan.badgeStyle}
                  size="xs"
                />
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            {/* Accesos rapidos */}
            <div className="grid grid-cols-2 gap-2">
              {tiles.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  onClick={close}
                  className="flex flex-col items-start gap-2 rounded-2xl border bg-card p-3 text-sm font-medium shadow-sm active:scale-[0.98]"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <t.icon className="h-5 w-5" />
                  </span>
                  {t.label}
                </Link>
              ))}
            </div>

            {/* Ayuda */}
            <p className="mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Ayuda
            </p>
            <button
              type="button"
              className={row}
              onClick={() => {
                close();
                setTimeout(() => openChat({ kind: "SUPPORT" }), 150);
              }}
            >
              <Headset className="h-5 w-5 text-violet-500" />
              <span className="flex-1">Hablar con soporte NIIX</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
            <Link href="/ayuda" onClick={close} className={row}>
              <BookOpen className="h-5 w-5 text-muted-foreground" />
              <span className="flex-1">Centro de ayuda</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Link>
            {user?.platformAdmin && (
              <Link href="/admin" onClick={close} className={row}>
                <ShieldCheck className="h-5 w-5 text-indigo-600" />
                <span className="flex-1">Panel de plataforma</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            )}

            {/* Preferencias */}
            <p className="mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Preferencias
            </p>
            <label className={cn(row, "cursor-pointer")}>
              <Moon className="h-5 w-5 text-muted-foreground" />
              <span className="flex-1">Modo oscuro</span>
              <Switch
                checked={isDark}
                onCheckedChange={(on) => switchTheme(setTheme, on ? "dark" : "light", document.activeElement)}
              />
            </label>
            <label className={cn(row, "cursor-pointer")}>
              <Volume2 className="h-5 w-5 text-muted-foreground" />
              <span className="flex-1">Sonidos del chat</span>
              <Switch
                checked={sound}
                onCheckedChange={(on) => {
                  setChatSoundEnabled(on);
                  setSound(on);
                }}
              />
            </label>
          </div>

          {/* Salir y version */}
          <div className="border-t px-3 py-3">
            <button
              type="button"
              onClick={() => setSignOutOpen(true)}
              className={cn(row, "text-red-600 dark:text-red-400")}
            >
              <LogOut className="h-5 w-5" />
              Cerrar sesión
            </button>
            <p className="px-3 pt-1 text-[11px] text-muted-foreground">
              NIIX {APP_VERSION_LABEL}
            </p>
          </div>
        </SheetContent>
      </Sheet>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </>
  );
}
