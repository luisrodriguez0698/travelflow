'use client';

import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { TwoFactorCard } from '@/components/two-factor-card';

/** /admin sin verificacion en dos pasos: primero se activa, luego se abre el panel. */
export function TwoFactorGate() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          <b>Activa la verificación en dos pasos para usar el panel.</b> Desde aquí se controlan todas las agencias, así que pedimos un código de tu celular además de la contraseña. Toma un minuto y es gratis.
        </p>
      </div>
      <TwoFactorCard onDone={() => router.refresh()} />
    </div>
  );
}
