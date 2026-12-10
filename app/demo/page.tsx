'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { Loader2 } from 'lucide-react';
import { PlaneMascot } from '@/components/plane-mascot';

// "Ver demo": entra a una agencia de ejemplo con datos ficticios (solo lectura).
export default function DemoPage() {
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    signIn('demo', { redirect: false })
      .then((res) => {
        if (res?.error) setError(res.error === 'CredentialsSignin' ? 'La demostración no está disponible por ahora.' : res.error);
        else window.location.href = '/dashboard';
      })
      .catch(() => setError('No se pudo abrir la demostración. Intenta de nuevo.'));
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gradient-to-b from-sky-50 to-white p-6 text-center dark:from-slate-950 dark:to-slate-900">
      <PlaneMascot size={72} mood={error ? 'idle' : 'happy'} />
      {error ? (
        <>
          <p className="font-semibold">{error}</p>
          <Link href="/" className="text-sm font-semibold text-blue-600 hover:underline">
            Volver al inicio
          </Link>
        </>
      ) : (
        <>
          <p className="flex items-center gap-2 font-semibold">
            <Loader2 className="h-4 w-4 animate-spin" /> Preparando la demostración…
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">Vas a entrar a una agencia de ejemplo. Puedes ver todo; los cambios no se guardan.</p>
        </>
      )}
    </div>
  );
}
