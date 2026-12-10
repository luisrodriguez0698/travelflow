import Link from 'next/link';
import { AlertTriangle, ArrowRight } from 'lucide-react';

/** Aviso arriba de cada pantalla: prueba por terminar o pago vencido. */
export function PlanWarning({ text }: { text: string }) {
  return (
    <Link
      href="/cuenta"
      className="mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100 dark:hover:bg-amber-500/20"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
      <span className="flex-1">{text}</span>
      <span className="flex shrink-0 items-center gap-1 font-medium">
        Ver mi plan <ArrowRight className="h-3.5 w-3.5" />
      </span>
    </Link>
  );
}
