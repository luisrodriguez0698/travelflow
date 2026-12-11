'use client';

import { useState } from 'react';
import { Loader2, MailWarning, X } from 'lucide-react';
import { toast } from '@/lib/toast';

/** Aviso amable mientras falta confirmar el correo (no bloquea nada). */
export function EmailVerifyBanner({ email }: { email: string }) {
  const [hidden, setHidden] = useState(false);
  const [sending, setSending] = useState(false);
  if (hidden) return null;

  const resend = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/profile/verify-email', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo reenviar');
      toast.success(`Te lo enviamos a ${email}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
      <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1">
        Confirma tu correo <b className="break-all">{email}</b> con el link que te enviamos.{' '}
        <button type="button" onClick={resend} disabled={sending} className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
          {sending && <Loader2 className="h-3 w-3 animate-spin" />}
          Reenviar
        </button>
      </p>
      <button type="button" onClick={() => setHidden(true)} aria-label="Ocultar" className="shrink-0 opacity-70 hover:opacity-100">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
