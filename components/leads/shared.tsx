import { cn } from '@/lib/utils';
import { LEAD_SOURCES, LEAD_STAGES, type LeadSource, type LeadStage } from '@/lib/lead-rules';

export interface LeadAgent {
  id: string;
  name: string;
  avatar: string | null;
}

const TZ = 'America/Mexico_City';
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: TZ });
/** "2026-12-10" de una fecha ISO (dia en Mexico) */
export const dayKey = (iso: string | Date) => dayKeyFmt.format(typeof iso === 'string' ? new Date(iso) : iso);
export const todayKey = () => dayKey(new Date());
/** Suma dias a hoy y devuelve "YYYY-MM-DD" */
export const addDaysKey = (days: number) => dayKey(new Date(Date.now() + days * 86_400_000));
/** "YYYY-MM-DD" -> Date local a mediodia (para el DatePicker) */
export const keyToDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const dateToKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Dias de hoy a la fecha (negativo = ya paso) */
export function daysUntil(iso: string) {
  const a = keyToDate(dayKey(iso)).getTime();
  const b = keyToDate(todayKey()).getTime();
  return Math.round((a - b) / 86_400_000);
}

export function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'justo ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `hace ${d} día${d === 1 ? '' : 's'}`;
  return shortDate(iso);
}

/** Link de WhatsApp (null si no hay un telefono valido) */
export function waLink(phone: string | null | undefined, text: string) {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) digits = `52${digits}`;
  if (digits.length < 11) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
export const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name;

export function travelSummary(l: { destination: string | null; travelFrom: string | null; travelTo: string | null; adults: number | null; children: number | null }) {
  const dates = l.travelFrom ? `${shortDate(l.travelFrom)}${l.travelTo ? ` – ${shortDate(l.travelTo)}` : ''}` : null;
  const pax =
    l.adults || l.children
      ? [l.adults ? `${l.adults} adulto${l.adults === 1 ? '' : 's'}` : null, l.children ? `${l.children} menor${l.children === 1 ? '' : 'es'}` : null].filter(Boolean).join(', ')
      : null;
  return [l.destination, dates, pax].filter(Boolean).join(' · ');
}

export function StagePill({ stage, className }: { stage: LeadStage; className?: string }) {
  const s = LEAD_STAGES[stage];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold', s.bg, s.tone, className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', s.dot)} />
      {s.label}
    </span>
  );
}

export function SourceChip({ source }: { source: LeadSource }) {
  return <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{LEAD_SOURCES[source].label}</span>;
}

/** Chip del siguiente paso: rojo si esta atrasado, ambar si es hoy */
export function NextActionChip({ at, note, className }: { at: string | null; note?: string | null; className?: string }) {
  if (!at) return null;
  const days = daysUntil(at);
  const label = days < 0 ? `Atrasado ${-days} día${days === -1 ? '' : 's'}` : days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : shortDate(at);
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
        days < 0 ? 'bg-red-500/15 text-red-700 dark:text-red-300' : days === 0 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-muted text-muted-foreground',
        className
      )}
      title={note ?? undefined}
    >
      ⏰ {label}
      {note ? <span className="truncate font-normal">· {note}</span> : null}
    </span>
  );
}
