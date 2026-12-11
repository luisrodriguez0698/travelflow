'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { KeyRound, Loader2, LogOut } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TwoFactorCard } from '@/components/two-factor-card';
import { toast } from '@/lib/toast';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';

/** Mi cuenta dentro del panel: contraseña, verificacion en dos pasos y sesiones. */
export function AdminAccount() {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [saving, setSaving] = useState(false);

  const changePassword = async () => {
    if (form.newPassword.length < PASSWORD_MIN_LENGTH) return toast.error(PASSWORD_MIN_MESSAGE);
    if (form.newPassword !== form.confirm) return toast.error('Las contraseñas no coinciden');
    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'password', currentPassword: form.currentPassword, newPassword: form.newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo cambiar la contraseña');
      toast.success('Contraseña cambiada. Vuelve a entrar con la nueva.');
      setTimeout(() => signOut({ callbackUrl: '/login?changed=1' }), 1200);
    } finally {
      setSaving(false);
    }
  };

  const closeAll = async () => {
    const res = await fetch('/api/profile/sessions', { method: 'POST' });
    if (!res.ok) return toast.error('No se pudo cerrar las sesiones');
    signOut({ callbackUrl: '/login?changed=1' });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Mi cuenta</h1>
        <p className="text-sm text-muted-foreground">La seguridad de tu acceso al panel.</p>
      </div>

      <Card className="space-y-4 p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <KeyRound className="h-5 w-5 text-blue-500" /> Contraseña
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Actual</Label>
            <Input type="password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" />
          </div>
          <div className="space-y-1.5">
            <Label>Nueva</Label>
            <Input type="password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label>Confirmar</Label>
            <Input type="password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} autoComplete="new-password" />
          </div>
        </div>
        <Button onClick={changePassword} disabled={saving || !form.currentPassword || !form.newPassword || !form.confirm}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Cambiar contraseña
        </Button>
      </Card>

      <TwoFactorCard />

      <Card className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold">Sesiones abiertas</h2>
          <p className="text-sm text-muted-foreground">Cierra tu sesión en todos los equipos donde hayas entrado.</p>
        </div>
        <Button variant="outline" onClick={closeAll}>
          <LogOut className="mr-2 h-4 w-4" /> Cerrar sesión en todos los equipos
        </Button>
      </Card>
    </div>
  );
}
