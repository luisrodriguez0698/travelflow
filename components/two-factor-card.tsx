'use client';

import { useEffect, useState } from 'react';
import { Copy, Download, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

type Status = { enabled: boolean; recoveryLeft: number };
type Mode = 'idle' | 'setup' | 'codes' | 'disable' | 'recovery';

async function call(body: Record<string, string>) {
  const res = await fetch('/api/profile/2fa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo completar');
  return data;
}

/** Mi perfil: verificacion en dos pasos con app de codigos (gratis). */
export function TwoFactorCard({ onDone }: { onDone?: () => void } = {}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch('/api/profile/2fa')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setStatus({ enabled: d.enabled, recoveryLeft: d.recoveryLeft }))
      .catch(() => undefined);

  useEffect(() => {
    void load();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo completar');
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const d = await call({ action: 'setup' });
      setQr(d.qr);
      setSecret(d.secret);
      setCode('');
      setMode('setup');
    });

  const enable = () =>
    run(async () => {
      const d = await call({ action: 'enable', code });
      setCodes(d.recoveryCodes);
      setMode('codes');
      toast.success('Verificación en dos pasos activada');
      await load();
    });

  const confirmWithPassword = (action: 'disable' | 'recovery') =>
    run(async () => {
      const d = await call({ action, password, code });
      setPassword('');
      setCode('');
      if (action === 'disable') {
        setMode('idle');
        toast.success('Verificación en dos pasos desactivada');
      } else {
        setCodes(d.recoveryCodes);
        setMode('codes');
      }
      await load();
    });

  const codesText = () => `Códigos de respaldo de TravelFlow (cada uno sirve una sola vez):\n\n${codes.join('\n')}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([codesText()], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'travelflow-codigos-de-respaldo.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card className="p-6">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-blue-500" />
        <h2 className="text-xl font-semibold">Verificación en dos pasos</h2>
        {status?.enabled && <Badge className="bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">Activada</Badge>}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Además de tu contraseña, al entrar se te pedirá un código de 6 dígitos de una app en tu celular (Google Authenticator, Microsoft Authenticator u otra). Así, aunque alguien sepa tu contraseña, no puede entrar. Es gratis.
      </p>

      {mode === 'idle' && status && !status.enabled && (
        <Button variant="gradient" onClick={start} disabled={busy}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
          Activar
        </Button>
      )}

      {mode === 'idle' && status?.enabled && (
        <div className="space-y-3">
          <p className="text-sm">
            Te quedan <b>{status.recoveryLeft}</b> códigos de respaldo.
            {status.recoveryLeft <= 2 && <span className="text-amber-600"> Genera nuevos pronto.</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setMode('recovery')}>
              Códigos de respaldo nuevos
            </Button>
            <Button variant="outline" className="text-red-600 hover:text-red-700" onClick={() => setMode('disable')}>
              <ShieldOff className="mr-2 h-4 w-4" /> Desactivar
            </Button>
          </div>
        </div>
      )}

      {mode === 'setup' && (
        <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="Código QR para tu app de códigos" width={180} height={180} className="rounded-xl border bg-white p-2" />}
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Instala Google Authenticator (o la app de códigos que prefieras).</li>
              <li>Toca <b className="text-foreground">+</b> y escanea este código QR.</li>
              <li>Escribe aquí el código de 6 dígitos que te muestra.</li>
            </ol>
            <p className="text-xs text-muted-foreground">
              ¿No puedes escanear? Escribe esta clave en la app: <code className="select-all break-all rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">{secret}</code>
            </p>
            <div className="flex gap-2">
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="max-w-[10rem] text-center tracking-[0.3em]" />
              <Button onClick={enable} disabled={busy || code.length !== 6}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirmar
              </Button>
              <Button variant="ghost" onClick={() => setMode('idle')} disabled={busy}>
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      )}

      {mode === 'codes' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
            <b>Guarda estos códigos en un lugar seguro.</b> Si pierdes tu celular, con uno de ellos puedes entrar (cada uno sirve una sola vez). No los volveremos a mostrar.
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-4 font-mono text-sm sm:grid-cols-4">
            {codes.map((c) => (
              <span key={c} className="select-all">
                {c}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigator.clipboard.writeText(codesText()).then(() => toast.success('Copiados'))}>
              <Copy className="mr-2 h-4 w-4" /> Copiar
            </Button>
            <Button variant="outline" onClick={download}>
              <Download className="mr-2 h-4 w-4" /> Descargar
            </Button>
            <Button
              onClick={() => {
                setMode('idle');
                onDone?.();
              }}
            >
              Ya los guardé
            </Button>
          </div>
        </div>
      )}

      {(mode === 'disable' || mode === 'recovery') && (
        <div className="space-y-3 sm:max-w-md">
          <p className="text-sm text-muted-foreground">
            {mode === 'disable' ? 'Para desactivarla, confirma tu contraseña y un código de tu app.' : 'Los códigos anteriores dejarán de servir. Confirma tu contraseña y un código de tu app.'}
          </p>
          <div className="space-y-1.5">
            <Label>Contraseña</Label>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="space-y-1.5">
            <Label>Código de la app (o de respaldo)</Label>
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))} inputMode="numeric" autoComplete="one-time-code" />
          </div>
          <div className="flex gap-2">
            <Button variant={mode === 'disable' ? 'destructive' : 'default'} onClick={() => confirmWithPassword(mode)} disabled={busy || !password || code.length < 6}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === 'disable' ? 'Desactivar' : 'Generar códigos nuevos'}
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')} disabled={busy}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
