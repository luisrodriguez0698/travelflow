'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { Loader2, LogOut } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

/** Confirmacion antes de cerrar sesion (en lugar del confirm del navegador). */
export function SignOutDialog({
  open,
  onOpenChange,
  callbackUrl = '/login',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  callbackUrl?: string;
}) {
  const [leaving, setLeaving] = useState(false);

  const leave = async () => {
    setLeaving(true);
    try {
      await signOut({ callbackUrl });
    } catch {
      setLeaving(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !leaving && onOpenChange(o)}>
      <AlertDialogContent className="sm:max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <LogOut className="h-5 w-5 text-red-600" /> ¿Cerrar sesión?
          </AlertDialogTitle>
          <AlertDialogDescription>Tendrás que volver a iniciar sesión para entrar. Lo que no hayas guardado se perderá.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={leaving}>Quedarme</AlertDialogCancel>
          {/* Boton normal (no AlertDialogAction) para que no se cierre antes de salir */}
          <Button variant="destructive" onClick={leave} disabled={leaving}>
            {leaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Cerrar sesión
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
