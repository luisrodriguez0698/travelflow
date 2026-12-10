'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Circle, KeyRound, Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';

export interface PlatformAccountRow {
  email: string;
  name: string | null;
  has2fa: boolean;
  inEnv: boolean;
}

const Step = ({ done, children }: { done: boolean; children: React.ReactNode }) => (
  <li className="flex gap-2">
    {done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
    <span className={done ? 'text-muted-foreground line-through' : undefined}>{children}</span>
  </li>
);

/** Crear la cuenta solo para el panel (separada de la cuenta de tu agencia). */
export function PlatformAccountForm({ accounts, currentEmail, currentIsPlatform }: { accounts: PlatformAccountRow[]; currentEmail: string; currentIsPlatform: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', email: '', password: '', currentPassword: '' });
  const [saving, setSaving] = useState(false);

  const create = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/platform-account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo crear la cuenta');
      toast.success('Cuenta del panel creada');
      setForm({ name: '', email: '', password: '', currentPassword: '' });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const acc = accounts[0];
  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <KeyRound className="h-5 w-5 text-primary" /> Cuenta del panel
        </h2>
        <p className="text-sm text-muted-foreground">
          Un correo y una contraseña solo para entrar a este panel, separados de la cuenta de tu agencia. Al entrar con ella llegas directo aquí.
        </p>
      </div>

      <div className="space-y-4 rounded-2xl border bg-card p-5">
        {accounts.length > 0 && (
          <div className="space-y-2">
            {accounts.map((a) => (
              <div key={a.email} className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
                <b>{a.email}</b>
                {a.name && <span className="text-muted-foreground">· {a.name}</span>}
                <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${a.inEnv ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                  {a.inEnv ? 'Con acceso al panel' : 'Falta en PLATFORM_ADMINS'}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${a.has2fa ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>
                  {a.has2fa ? '2 pasos activa' : '2 pasos pendiente'}
                </span>
              </div>
            ))}
          </div>
        )}

        {acc ? (
          <ol className="space-y-1.5 text-sm">
            <Step done>Crear la cuenta del panel.</Step>
            <Step done={acc.inEnv}>
              En Railway, en la variable <code className="rounded bg-muted px-1">PLATFORM_ADMINS</code>, agrega <b>{acc.email}</b> separado por coma (deja también el tuyo por ahora) y espera a que se publique.
            </Step>
            <Step done={acc.has2fa}>En una ventana de incógnito entra con {acc.email}: te pedirá activar la verificación en dos pasos.</Step>
            <Step done={currentIsPlatform}>
              Cuando ya entres bien con la cuenta nueva, quita <b>{currentIsPlatform ? 'tu correo de agencia' : currentEmail}</b> de <code className="rounded bg-muted px-1">PLATFORM_ADMINS</code>.
            </Step>
          </ol>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Nombre</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Luis (plataforma)" />
            </div>
            <div className="space-y-1.5">
              <Label>Correo nuevo (solo para el panel)</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label>Contraseña nueva</Label>
              <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" placeholder="Distinta a la de tu agencia" />
            </div>
            <div className="space-y-1.5">
              <Label>Tu contraseña actual (para confirmar)</Label>
              <Input type="password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" />
            </div>
            <div className="sm:col-span-2">
              <Button onClick={create} disabled={saving || !form.name || !form.email || !form.password || !form.currentPassword}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                Crear cuenta del panel
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
