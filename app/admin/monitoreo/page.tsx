import Link from 'next/link';
import { Activity, Bug, CreditCard, ExternalLink, Server, ShieldAlert, TrainFront, Users } from 'lucide-react';
import { prismaBase } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { presenceSummary } from '@/lib/realtime';
import { sentrySnapshot, type SentrySnapshot } from '@/lib/sentry-api';
import { securityLabel, securitySeverity } from '@/lib/security-shared';
import { APP_VERSION_LABEL } from '@/lib/app-version';
import { formatMoney } from '@/lib/plans';
import { Kpi, SectionCard, fromNow } from '@/components/admin/ui';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;
/** Reintentos de un aviso de Meta antes de darlo por perdido (igual que lib/inbox) */
const WEBHOOK_MAX_ATTEMPTS = 5;

/** Medianoche de hoy en Mexico (el servidor corre en UTC). */
function startOfTodayMx(): Date {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  return new Date(`${day}T00:00:00-06:00`);
}

function fmtUptime(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
}

async function dbLatency(): Promise<number | null> {
  const t = performance.now();
  try {
    await prismaBase.$queryRaw`SELECT 1`;
    return Math.round(performance.now() - t);
  } catch {
    return null;
  }
}

function SentryCard({ data }: { data: SentrySnapshot }) {
  if (data.status === 'off') {
    return (
      <SectionCard title={<span className="flex items-center gap-2"><Bug className="h-4 w-4 text-violet-500" /> Errores de la app (Sentry)</span>}>
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Conecta Sentry para ver aquí los errores sin entrar a su página.</p>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>En Sentry: Settings → Account → Personal Tokens → Create New Token, con permisos <b>Project: Read</b> e <b>Issue &amp; Event: Read</b>.</li>
            <li>En Railway agrega las variables que faltan: {data.missing.map((m) => <code key={m} className="mx-0.5 rounded bg-muted px-1 py-0.5 text-xs">{m}</code>)}</li>
            <li>Vuelve a publicar. SENTRY_ORG es el nombre antes de .sentry.io y SENTRY_PROJECT el del proyecto (ej. javascript-nextjs).</li>
          </ol>
        </div>
      </SectionCard>
    );
  }
  if (data.status === 'error') {
    return (
      <SectionCard title={<span className="flex items-center gap-2"><Bug className="h-4 w-4 text-violet-500" /> Errores de la app (Sentry)</span>}>
        <p className="text-sm text-red-600 dark:text-red-400">No se pudo leer Sentry: {data.message}</p>
      </SectionCard>
    );
  }
  return (
    <SectionCard
      title={<span className="flex items-center gap-2"><Bug className="h-4 w-4 text-violet-500" /> Errores de la app (Sentry · 24 h)</span>}
      action={
        <a href={data.issuesUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          Abrir Sentry <ExternalLink className="h-3.5 w-3.5" />
        </a>
      }
    >
      {data.issues.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Sin errores en las últimas 24 horas. 🎉</p>
      ) : (
        <ul className="-my-1 divide-y">
          {data.issues.map((i) => (
            <li key={i.id}>
              <a href={i.permalink} target="_blank" rel="noopener noreferrer" className="flex items-start justify-between gap-3 rounded-lg px-1 py-2.5 hover:bg-muted/50">
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', i.level === 'fatal' || i.level === 'error' ? 'bg-red-500' : i.level === 'warning' ? 'bg-amber-500' : 'bg-sky-500')} />
                    <span className="truncate text-sm font-medium">{i.title}</span>
                  </span>
                  <span className="block truncate pl-4 text-xs text-muted-foreground">
                    {i.culprit || 'Sin ubicación'} · visto {fromNow(i.lastSeen)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums">
                  <b className="block text-sm">{i.count.toLocaleString('es-MX')}</b>
                  <span className="text-muted-foreground">{i.users} usuario{i.users === 1 ? '' : 's'}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

const LINKS = (sentryOrg?: string) => [
  { label: 'Sentry', hint: 'Errores', href: sentryOrg ? `https://${sentryOrg}.sentry.io/issues/` : 'https://sentry.io', icon: Bug },
  { label: 'Railway', hint: 'Servidor y base de datos', href: 'https://railway.com/dashboard', icon: TrainFront },
  { label: 'Stripe', hint: 'Cobros de suscripciones', href: 'https://dashboard.stripe.com', icon: CreditCard },
  { label: 'Meta', hint: 'WhatsApp e Instagram', href: 'https://developers.facebook.com/apps', icon: Activity },
];

export default async function AdminMonitoringPage() {
  await platformAdminOr404();
  const today = startOfTodayMx();
  const last24h = new Date(Date.now() - DAY);
  const presence = presenceSummary();

  const [latency, sentry, security, auditByTenant, salesToday, quotesToday, incomesToday, aiToday, aiFailed, webhooksPending, webhooksLost] = await Promise.all([
    dbLatency(),
    sentrySnapshot(),
    prismaBase.securityEvent.groupBy({ by: ['type'], where: { createdAt: { gte: last24h } }, _count: { _all: true } }),
    prismaBase.auditLog.groupBy({ by: ['tenantId'], where: { createdAt: { gte: today } }, _count: { _all: true } }),
    prismaBase.booking.count({ where: { type: 'SALE', createdAt: { gte: today } } }),
    prismaBase.booking.count({ where: { type: 'QUOTATION', createdAt: { gte: today } } }),
    prismaBase.bankTransaction.aggregate({ where: { type: 'INCOME', status: 'ACTIVE', createdAt: { gte: today } }, _count: { _all: true }, _sum: { amount: true } }),
    prismaBase.aiUsage.count({ where: { createdAt: { gte: today } } }),
    prismaBase.aiUsage.count({ where: { createdAt: { gte: today }, ok: false } }),
    prismaBase.webhookEvent.count({ where: { status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: WEBHOOK_MAX_ATTEMPTS } } }),
    prismaBase.webhookEvent.count({ where: { status: 'FAILED', attempts: { gte: WEBHOOK_MAX_ATTEMPTS }, receivedAt: { gte: new Date(Date.now() - 7 * DAY) } } }),
  ]);

  // Agencias mas activas hoy (cambios registrados) + quien esta conectado ahora
  const topActive = [...auditByTenant].sort((a, b) => b._count._all - a._count._all).slice(0, 6);
  const nameIds = [...new Set([...topActive.map((t) => t.tenantId), ...presence.byTenant.keys()])];
  const names = new Map((await prismaBase.tenant.findMany({ where: { id: { in: nameIds } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));

  const secTotals = { critical: 0, warning: 0, info: 0 };
  for (const g of security) secTotals[securitySeverity(g.type)] += g._count._all;
  const secTop = [...security].filter((g) => securitySeverity(g.type) !== 'info').sort((a, b) => b._count._all - a._count._all).slice(0, 4);

  const mem = process.memoryUsage();
  const rssMb = Math.round(mem.rss / 1024 / 1024);
  const sentryErrors = sentry.status === 'ok' ? sentry.unresolved : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Centro de monitoreo</h1>
        <p className="text-sm text-muted-foreground">Salud del sistema, errores, seguridad y uso de hoy en un solo lugar. Se actualiza solo cada 30 segundos.</p>
      </div>

      {/* Estado general */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Base de datos"
          value={latency === null ? 'Caída' : `${latency} ms`}
          hint={latency === null ? 'No responde' : latency < 150 ? 'Responde rápido' : latency < 500 ? 'Algo lenta' : 'Muy lenta'}
          tone={latency === null ? 'bad' : latency < 150 ? 'good' : latency < 500 ? 'warn' : 'bad'}
        />
        <Kpi label="En línea ahora" value={presence.users} hint={`${presence.tenants} agencia${presence.tenants === 1 ? '' : 's'} · ${presence.tabs} pestañas`} />
        <Kpi
          label="Errores sin resolver (24 h)"
          value={sentryErrors ?? '—'}
          hint={sentry.status === 'ok' ? `${sentry.newToday} nuevo${sentry.newToday === 1 ? '' : 's'} hoy` : sentry.status === 'off' ? 'Sentry sin conectar' : 'No se pudo leer Sentry'}
          tone={sentryErrors === null ? 'default' : sentryErrors === 0 ? 'good' : sentryErrors < 10 ? 'warn' : 'bad'}
        />
        <Kpi
          label="Seguridad (24 h)"
          value={secTotals.critical + secTotals.warning}
          hint={secTotals.critical ? `${secTotals.critical} crítico${secTotals.critical === 1 ? '' : 's'}` : 'Sin eventos críticos'}
          tone={secTotals.critical ? 'bad' : secTotals.warning > 20 ? 'warn' : 'good'}
          href="/admin/seguridad?range=24h"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <SentryCard data={sentry} />

          {/* Uso de hoy */}
          <SectionCard title={<span className="flex items-center gap-2"><Users className="h-4 w-4 text-sky-500" /> Uso de hoy</span>}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Kpi label="Agencias activas" value={auditByTenant.length} hint="Hicieron algún cambio hoy" />
              <Kpi label="Ventas nuevas" value={salesToday} />
              <Kpi label="Cotizaciones nuevas" value={quotesToday} />
              <Kpi label="Cobros registrados" value={incomesToday._count._all} hint={formatMoney(incomesToday._sum.amount ?? 0)} />
              <Kpi label="Uso de Pilo IA" value={aiToday} hint={aiFailed ? `${aiFailed} con error` : 'Sin errores'} tone={aiFailed > 5 ? 'warn' : 'default'} />
              <Kpi
                label="Avisos de Meta"
                value={webhooksPending}
                hint={webhooksLost ? `${webhooksLost} perdidos (7 días)` : 'En cola por procesar'}
                tone={webhooksLost ? 'bad' : webhooksPending > 20 ? 'warn' : 'default'}
              />
            </div>
            {topActive.length > 0 && (
              <div className="mt-4">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Más activas hoy</p>
                <ul className="divide-y">
                  {topActive.map((t) => {
                    const online = presence.byTenant.get(t.tenantId) ?? 0;
                    return (
                      <li key={t.tenantId}>
                        <Link href={`/admin/agencias/${t.tenantId}`} className="flex items-center justify-between gap-3 rounded-lg px-1 py-2 hover:bg-muted/50">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className={cn('h-2 w-2 shrink-0 rounded-full', online ? 'bg-emerald-500' : 'bg-muted-foreground/30')} title={online ? 'En línea' : 'Desconectada'} />
                            <span className="truncate text-sm font-medium">{names.get(t.tenantId) ?? 'Agencia eliminada'}</span>
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {t._count._all} cambio{t._count._all === 1 ? '' : 's'}
                            {online ? ` · ${online} en línea` : ''}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-5">
          {/* Seguridad */}
          <SectionCard
            title={<span className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-red-500" /> Seguridad (24 h)</span>}
            action={<Link href="/admin/seguridad?range=24h" className="text-xs font-medium text-primary hover:underline">Ver detalle</Link>}
          >
            {secTop.length === 0 ? (
              <p className="py-3 text-center text-sm text-muted-foreground">Nada fuera de lo normal.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {secTop.map((g) => (
                  <li key={g.type} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', securitySeverity(g.type) === 'critical' ? 'bg-red-500' : 'bg-amber-500')} />
                      <span className="truncate">{securityLabel(g.type)}</span>
                    </span>
                    <b className="tabular-nums">{g._count._all}</b>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {/* Servidor */}
          <SectionCard title={<span className="flex items-center gap-2"><Server className="h-4 w-4 text-emerald-500" /> Servidor</span>}>
            <dl className="space-y-2 text-sm">
              {[
                ['Versión', APP_VERSION_LABEL],
                ['Encendido desde hace', fmtUptime(process.uptime())],
                ['Memoria en uso', `${rssMb} MB`],
                ['Node.js', process.version],
                ['Entorno', process.env.NODE_ENV ?? '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-medium tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">Cada publicación reinicia el servidor: «En línea ahora» y «Encendido desde» empiezan de cero.</p>
          </SectionCard>

          {/* Accesos rapidos */}
          <SectionCard title="Accesos rápidos">
            <ul className="space-y-1">
              {LINKS(process.env.SENTRY_ORG && /^[a-z0-9-]+$/i.test(process.env.SENTRY_ORG) ? process.env.SENTRY_ORG : undefined).map((l) => (
                <li key={l.label}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
                    <l.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{l.label}</span>
                      <span className="block text-xs text-muted-foreground">{l.hint}</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
