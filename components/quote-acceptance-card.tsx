import { format } from 'date-fns';
import { Zoomable } from '@/components/ui/zoomable';
import { es } from 'date-fns/locale';
import { BadgeCheck, PenLine } from 'lucide-react';
import { Card } from '@/components/ui/card';

export interface QuoteAcceptanceInfo {
  quoteAcceptedAt?: string | null;
  quoteAcceptedName?: string | null;
  quoteSignature?: string | null;
  quoteAcceptedIp?: string | null;
  quoteAcceptedUa?: string | null;
}

function device(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : null;
  return [browser, os].filter(Boolean).join(' en ') || null;
}

/** Constancia de que el cliente acepto la cotizacion desde su link (con firma si la dibujo). */
export function QuoteAcceptanceCard({ info }: { info: QuoteAcceptanceInfo }) {
  if (!info.quoteAcceptedAt) return null;
  const when = format(new Date(info.quoteAcceptedAt), "d 'de' MMMM yyyy, HH:mm", { locale: es });
  const dev = device(info.quoteAcceptedUa);
  const safeSig = info.quoteSignature && info.quoteSignature.startsWith('data:image/png;base64,') ? info.quoteSignature : null;
  return (
    <Card className="flex flex-col gap-4 border-emerald-200 bg-emerald-50/60 p-5 dark:border-emerald-500/30 dark:bg-emerald-500/10 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
          <BadgeCheck className="h-5 w-5" /> {safeSig ? 'El cliente aceptó y firmó la cotización' : 'El cliente aceptó la cotización'}
        </p>
        <p className="text-sm text-emerald-900/80 dark:text-emerald-100/80">
          {info.quoteAcceptedName ? <b>{info.quoteAcceptedName}</b> : 'Desde su link'} · {when}
        </p>
        {(info.quoteAcceptedIp || dev) && (
          <p className="text-xs text-emerald-900/60 dark:text-emerald-100/60">
            {[info.quoteAcceptedIp ? `IP ${info.quoteAcceptedIp}` : null, dev].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {safeSig ? (
        <Zoomable src={safeSig} name={`Firma de ${info.quoteAcceptedName ?? 'el cliente'}`} className="h-20 w-48 shrink-0 rounded-lg border bg-white" iconClassName="h-6 w-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={safeSig} alt={`Firma de ${info.quoteAcceptedName ?? 'el cliente'}`} className="h-full w-full object-contain p-1" />
        </Zoomable>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-900/60 dark:text-emerald-100/60">
          <PenLine className="h-3.5 w-3.5" /> Sin firma
        </span>
      )}
    </Card>
  );
}
