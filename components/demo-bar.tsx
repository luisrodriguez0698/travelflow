'use client';

import { signOut } from 'next-auth/react';
import { Eye, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Aviso fijo en la agencia de demostracion: solo lectura + invitacion a registrarse. */
export function DemoBar() {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-violet-300 bg-gradient-to-r from-violet-50 to-sky-50 px-4 py-3 text-sm dark:border-violet-500/40 dark:from-violet-500/10 dark:to-sky-500/10 sm:flex-row sm:items-center">
      <Eye className="hidden h-5 w-5 shrink-0 text-violet-600 sm:block" />
      <p className="flex-1">
        <b>Estás en la demostración.</b> Es una agencia de ejemplo con datos ficticios: explora todo lo que quieras, los cambios no se guardan.
      </p>
      <Button size="sm" variant="gradient" onClick={() => signOut({ callbackUrl: '/register' })}>
        <Rocket className="mr-1.5 h-4 w-4" /> Registrar mi agencia
      </Button>
    </div>
  );
}
