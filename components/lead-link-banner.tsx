import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { leadFolio } from '@/lib/lead-rules';

/** Aviso en Nueva cotizacion / Nueva venta cuando se abrio desde un prospecto. */
export function LeadLinkBanner({ leadId, kind }: { leadId: string; kind: 'quote' | 'sale' }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-300/60 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
      <UserPlus className="h-4 w-4 shrink-0" />
      <span>
        {kind === 'quote' ? 'Cotización' : 'Venta'} para el prospecto <b>{leadFolio(leadId)}</b>. Al guardar, el prospecto pasa a{' '}
        <b>{kind === 'quote' ? 'Cotizado' : 'Vendido'}</b>.
      </span>
      <Link href={`/leads?id=${leadId}`} className="ml-auto font-semibold underline-offset-2 hover:underline">
        Ver prospecto
      </Link>
    </div>
  );
}
