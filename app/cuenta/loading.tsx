import { Loader2 } from 'lucide-react';

// Se muestra al instante mientras el servidor arma "Mi plan" (por ejemplo, al volver
// de la pantalla de pago de Stripe, que ademas confirma el pago).
export default function AccountLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="flex flex-col items-center gap-3 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="font-semibold">Cargando tu plan…</p>
        <p className="text-sm text-muted-foreground">Si acabas de pagar, estamos confirmándolo con Stripe.</p>
      </div>
    </div>
  );
}
