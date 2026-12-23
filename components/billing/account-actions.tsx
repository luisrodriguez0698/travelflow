'use client';

import { useState } from 'react';
import { SignOutDialog } from '@/components/sign-out-dialog';
import { ArrowLeft, ArrowRight, Loader2, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

/** Abre la pantalla de pago (o el portal) de Stripe. */
export function PayButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="gradient"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await fetch('/api/billing/checkout', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.url) {
          setBusy(false);
          toast.error(data.error || 'No se pudo abrir la pantalla de pago');
          return;
        }
        window.location.href = data.url;
      }}
    >
      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {label}
    </Button>
  );
}

/** Entra al sistema renovando la sesion (por si la cookie aun decia "bloqueada"). */
export function EnterButton() {
  return (
    <Button asChild size="sm">
      <a href="/session-refresh?to=%2Fdashboard">
        Entrar al sistema <ArrowRight className="ml-1.5 h-4 w-4" />
      </a>
    </Button>
  );
}

export function SignOutButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <LogOut className="mr-1.5 h-4 w-4" /> Cerrar sesión
      </Button>
      <SignOutDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Regresa a donde estaba (si llego desde el sistema); si no, al inicio. No cierra sesion. */
export function BackButton() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        const fromApp = typeof document !== 'undefined' && document.referrer.startsWith(window.location.origin);
        if (fromApp && window.history.length > 1) router.back();
        else router.push('/dashboard');
      }}
    >
      <ArrowLeft className="mr-1.5 h-4 w-4" /> Volver
    </Button>
  );
}
