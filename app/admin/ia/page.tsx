import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { aiDailyCost, aiUsageReport } from '@/lib/ai';
import { aiLimit, formatMoney } from '@/lib/plans';
import { HELP_DAILY_PER_TENANT, HELP_DAILY_PER_USER } from '@/lib/pilo-help';
import { Kpi, SectionCard } from '@/components/admin/ui';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// Consumo de IA (Anthropic) por agencia: cuanto cuesta Pilo IA (lo cubre el plan de
// la agencia) y Pilo Ayuda (lo pagas tu como plataforma). Costos ESTIMADOS con la
// tabla de precios de lib/ai.ts; el cobro real esta en la consola de Anthropic.

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Mes en hora de Mexico (UTC-6): inicio y fin. */
function monthRange(ym: string | undefined) {
  const now = new Date(Date.now() - 6 * 3600_000);
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth() + 1;
  const match = ym && /^(\d{4})-(\d{2})$/.exec(ym);
  if (match && +match[2] >= 1 && +match[2] <= 12) {
    y = +match[1];
    m = +match[2];
  }
  const from = new Date(Date.UTC(y, m - 1, 1, 6));
  const to = new Date(Date.UTC(y, m, 1, 6));
  const key = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}`;
  return {
    from,
    to,
    label: `${MONTHS[m - 1]} ${y}`,
    days: new Date(Date.UTC(y, m, 0)).getUTCDate(),
    prev: key(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1),
    next: key(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1),
    isCurrent: y === now.getUTCFullYear() && m === now.getUTCMonth() + 1,
    isFuture: Date.UTC(y, m - 1, 1) > Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    year: y,
    month: m,
    elapsedDays: now.getUTCDate(),
  };
}

/** USD con mas decimales cuando son centavos. */
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n > 0 && n < 1 ? 3 : 2, maximumFractionDigits: n > 0 && n < 1 ? 3 : 2 })}`;

// Colores validados (azul / naranja) para claro y oscuro
const AGENCY = 'bg-[#257de0] dark:bg-[#338ced]';
const HELP = 'bg-[#f47230] dark:bg-[#e76624]';

export default async function AdminAiPage(props: { searchParams: Promise<{ mes?: string }> }) {
  const searchParams = await props.searchParams;
  await platformAdminOr404();
  const range = monthRange(searchParams.mes);
  const [rows, daily] = await Promise.all([aiUsageReport(range.from, range.to), aiDailyCost(range.from, range.to)]);

  const tenants = rows.length
    ? await prisma.tenant.findMany({
        where: { id: { in: rows.map((r) => r.tenantId) } },
        select: { id: true, name: true, subscription: { select: { extraAiPacks: true, plan: { select: { name: true, priceMonthly: true, currency: true, maxAiRequests: true } } } } },
      })
    : [];
  const byId = new Map(tenants.map((t) => [t.id, t]));

  const total = rows.reduce((s, r) => s + r.totalCostUsd, 0);
  const agency = rows.reduce((s, r) => s + r.agencyCostUsd, 0);
  const help = rows.reduce((s, r) => s + r.helpCostUsd, 0);
  const agencyReq = rows.reduce((s, r) => s + r.agencyRequests, 0);
  const helpReq = rows.reduce((s, r) => s + r.helpRequests, 0);
  const projected = range.isCurrent && range.elapsedDays > 0 ? (total / range.elapsedDays) * range.days : null;

  // Barras por dia (todos los dias del mes, aunque no haya uso)
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = Array.from({ length: range.days }, (_, i) => {
    const day = `${range.year}-${String(range.month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
    const d = byDay.get(day);
    return { n: i + 1, agency: d?.agency ?? 0, help: d?.help ?? 0 };
  });
  const maxDay = Math.max(...days.map((d) => d.agency + d.help), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Consumo de IA</h1>
          <p className="text-sm text-muted-foreground">
            Cuánto cuesta la IA por agencia: <b>Pilo IA</b> (viene en su plan) y <b>Pilo Ayuda</b> (la pagas tú). Montos estimados en dólares; el cobro real está en tu
            consola de Anthropic.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
          <Link href={`/admin/ia?mes=${range.prev}`} className="rounded-md p-1.5 hover:bg-muted" aria-label="Mes anterior">
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <span className="min-w-[8.5rem] text-center text-sm font-semibold capitalize">{range.label}</span>
          {range.isCurrent || range.isFuture ? (
            <span className="p-1.5 opacity-30" aria-hidden>
              <ChevronRight className="h-4 w-4" />
            </span>
          ) : (
            <Link href={`/admin/ia?mes=${range.next}`} className="rounded-md p-1.5 hover:bg-muted" aria-label="Mes siguiente">
              <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Costo total del mes" value={usd(total)} hint={projected != null ? `Al cierre del mes: ~${usd(projected)}` : undefined} />
        <Kpi label="Pagas tú · Pilo Ayuda" value={usd(help)} hint={`${helpReq.toLocaleString('es-MX')} preguntas`} tone={help > 0 ? 'warn' : 'default'} />
        <Kpi label="Pilo IA de agencias" value={usd(agency)} hint={`${agencyReq.toLocaleString('es-MX')} usos · lo cubre su plan`} />
        <Kpi label="Agencias que usan IA" value={rows.length} hint={rows[0] ? `La que más: ${byId.get(rows[0].tenantId)?.name ?? '—'}` : 'Aún sin uso este mes'} />
      </div>

      <SectionCard
        title="Costo por día"
        action={
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className={cn('h-2.5 w-2.5 rounded-sm', AGENCY)} /> Pilo IA (agencias)
            </span>
            <span className="flex items-center gap-1.5">
              <span className={cn('h-2.5 w-2.5 rounded-sm', HELP)} /> Pilo Ayuda (tú)
            </span>
          </div>
        }
      >
        {maxDay === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Sin consumo de IA en {range.label}.</p>
        ) : (
          <div role="img" aria-label={`Costo de IA por día en ${range.label}. Máximo ${usd(maxDay)} en un día.`}>
            <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
              <span>{usd(maxDay)}</span>
            </div>
            <div className="flex h-40 items-end gap-[2px] border-b border-border/60">
              {days.map((d) => {
                const sum = d.agency + d.help;
                const h = maxDay ? (sum / maxDay) * 100 : 0;
                return (
                  <div key={d.n} className="group relative flex h-full flex-1 items-end">
                    {/* Zona de hover mas grande que la barra */}
                    <div className="flex w-full flex-col justify-end gap-[2px]" style={{ height: `${Math.max(sum > 0 ? 2 : 0, h)}%` }}>
                      {d.help > 0 && <div className={cn('w-full rounded-t-[3px]', HELP)} style={{ flexGrow: d.help }} />}
                      {d.agency > 0 && <div className={cn('w-full', d.help > 0 ? '' : 'rounded-t-[3px]', AGENCY)} style={{ flexGrow: d.agency }} />}
                    </div>
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md group-hover:block">
                      <p className="font-semibold">
                        {d.n} de {MONTHS[range.month - 1]}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 rounded-sm', AGENCY)} /> Pilo IA: {usd(d.agency)}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 rounded-sm', HELP)} /> Ayuda: {usd(d.help)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
              <span>1</span>
              <span>{Math.ceil(range.days / 2)}</span>
              <span>{range.days}</span>
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Por agencia (de la que más consume a la que menos)">
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Ninguna agencia ha usado IA en {range.label}.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">#</th>
                  <th className="px-2 py-2 font-medium">Agencia</th>
                  <th className="px-2 py-2 text-right font-medium">Pilo IA</th>
                  <th className="px-2 py-2 text-right font-medium">Costo Pilo IA</th>
                  <th className="px-2 py-2 text-right font-medium">Ayuda</th>
                  <th className="px-2 py-2 text-right font-medium">Pagas tú</th>
                  <th className="px-2 py-2 text-right font-medium">Total</th>
                  <th className="px-4 py-2 font-medium">Parte del total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const t = byId.get(r.tenantId);
                  const plan = t?.subscription?.plan ?? null;
                  const limit = t?.subscription ? aiLimit(t.subscription) : null;
                  const share = total > 0 ? (r.totalCostUsd / total) * 100 : 0;
                  return (
                    <tr key={r.tenantId} className="border-b last:border-0 hover:bg-muted/40">
                      <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className="px-2 py-2.5">
                        <Link href={`/admin/agencias/${r.tenantId}`} className="font-medium hover:underline">
                          {t?.name ?? 'Agencia eliminada'}
                        </Link>
                        {plan && (
                          <p className="text-xs text-muted-foreground">
                            {plan.name} · {formatMoney(plan.priceMonthly, plan.currency)}/mes
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {r.agencyRequests.toLocaleString('es-MX')}
                        {limit != null && <span className="text-muted-foreground"> / {limit}</span>}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{usd(r.agencyCostUsd)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{r.helpRequests.toLocaleString('es-MX')}</td>
                      <td className="px-2 py-2.5 text-right font-medium tabular-nums">{usd(r.helpCostUsd)}</td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular-nums">{usd(r.totalCostUsd)}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2" title={`${share.toFixed(1)}% del costo del mes`}>
                          <div className="flex h-2 w-28 gap-[2px] overflow-hidden rounded-full bg-muted">
                            {r.agencyCostUsd > 0 && <div className={cn('h-full', AGENCY)} style={{ width: `${(r.agencyCostUsd / (total || 1)) * 100}%` }} />}
                            {r.helpCostUsd > 0 && <div className={cn('h-full', HELP)} style={{ width: `${(r.helpCostUsd / (total || 1)) * 100}%` }} />}
                          </div>
                          <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">{share.toFixed(1)}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <p className="text-xs text-muted-foreground">
        Límites de Pilo Ayuda: {HELP_DAILY_PER_USER} preguntas por persona y {HELP_DAILY_PER_TENANT} por agencia al día (en lib/pilo-help.ts). Los costos usan la
        tabla de precios de lib/ai.ts: revísala contra los precios vigentes de Anthropic.
      </p>
    </div>
  );
}
