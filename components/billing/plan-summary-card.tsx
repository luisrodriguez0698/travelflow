'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, CalendarClock, Check, FileCheck2, FileText, Gift, HardDrive, Lock, MessageCircle, Receipt, Sparkles, Users } from 'lucide-react';
import { openChat } from '@/components/chat/chat-open';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { discountText } from '@/lib/offer-math';
import { BILLING_MODE_LABELS, PAYMENT_METHOD_LABELS, STATUS_COLORS, STATUS_LABELS, formatBytes, formatMoney, planItemLabel, type BillingMode, type SubscriptionStatus } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { PlanBadge } from './plan-badge';
import { Ring, planCountdown, toneFor, usagePct, usePlanSummary } from './plan-usage';

const fmt = (d: string | Date | null) => (d ? format(new Date(d), "d 'de' MMMM yyyy", { locale: es }) : '—');

function Gauge({ icon: Icon, title, pct, tone, center, sub, delay }: { icon: typeof Users; title: string; pct: number; tone: 'ok' | 'warn' | 'bad'; center: React.ReactNode; sub: React.ReactNode; delay: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      className="flex items-center gap-4 rounded-2xl border bg-gradient-to-br from-background to-muted/40 p-4"
    >
      <Ring pct={pct} tone={tone}>
        {center}
      </Ring>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <Icon className="h-3.5 w-3.5" /> {title}
        </p>
        <div className="mt-1 text-sm">{sub}</div>
      </div>
    </motion.div>
  );
}

/** "Tu plan" en Configuracion: insignia, uso con graficas, proximo pago, modulos y recibos. */
export function PlanSummaryCard() {
  const data = usePlanSummary();
  if (!data) return null;

  const free = !data.hasPlan || data.billingMode === 'NONE';
  const status = data.status as SubscriptionStatus | null;
  const usersPct = usagePct(data.users, data.maxUsers);
  const storagePct = usagePct(data.storageBytes, data.maxStorageBytes);
  const waPct = data.wa ? usagePct(data.wa.used, data.wa.limit) : null;
  const aiPct = data.ai ? usagePct(data.ai.used, data.ai.limit) : null;
  const gauges = 3 + (data.wa ? 1 : 0) + (data.ai ? 1 : 0);
  const countdown = planCountdown(data);
  const daysPct = countdown ? Math.max(0, Math.min(100, (countdown.days / countdown.total) * 100)) : 100;
  const daysTone = !countdown ? 'ok' : countdown.days <= 3 ? 'bad' : countdown.days <= 7 ? 'warn' : 'ok';

  return (
    <Card className="overflow-hidden">
      {/* Encabezado con la insignia */}
      <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-6 py-5 text-white">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Tu plan de NIIX</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold">{data.planName ?? 'Fundador'}</h2>
              {data.planName && <PlanBadge name={data.planName} badgeStyle={data.badgeStyle} />}
              {status ? (
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_COLORS[status])}>{STATUS_LABELS[status] ?? status}</span>
              ) : (
                <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-xs font-medium text-emerald-200">Todo incluido</span>
              )}
            </div>
            <p className="mt-1 text-sm text-white/70">
              {free ? 'Sin costo' : `${formatMoney(data.price, data.currency)} / ${data.interval === 'YEARLY' ? 'año' : 'mes'}`}
              {!free && data.billingMode && ` · ${BILLING_MODE_LABELS[data.billingMode as BillingMode]?.split(' (')[0] ?? ''}`}
              {` · con nosotros desde el ${fmt(data.startedAt)}`}
            </p>
          </div>
          <Button asChild size="sm" className="bg-white text-slate-900 hover:bg-white/90">
            <Link href="/cuenta">
              Ver mi plan, pagos y recibos <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      <div className="space-y-5 p-6">
        {data.warning && (
          <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {data.warning}
          </p>
        )}

        {data.discount && !free && (
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <Gift className="h-4 w-4 shrink-0" />
            Tienes {discountText({ discountType: data.discount.type, discountValue: data.discount.value })}
            {data.discount.endsAt ? ` hasta el ${fmt(data.discount.endsAt)}; después pagas ${formatMoney(data.normalPrice, data.currency)}.` : '.'}
          </p>
        )}

        {/* Uso del plan */}
        <div className={cn('grid gap-3 md:grid-cols-3', gauges === 4 && 'md:grid-cols-2 xl:grid-cols-4', gauges === 5 && 'md:grid-cols-2 xl:grid-cols-3')}>
          <Gauge
            icon={Users}
            title="Usuarios"
            pct={usersPct ?? 100}
            tone={toneFor(usersPct)}
            delay={0}
            center={
              <>
                <span className="text-xl font-bold tabular-nums">{data.users}</span>
                <span className="text-[10px] text-muted-foreground">{data.maxUsers != null ? `de ${data.maxUsers}` : 'sin límite'}</span>
              </>
            }
            sub={
              data.maxUsers != null ? (
                data.users >= data.maxUsers ? (
                  <span className="font-medium text-red-600">Llegaste al límite</span>
                ) : (
                  <>Puedes invitar a <b>{data.maxUsers - data.users}</b> más</>
                )
              ) : (
                'Invita a todo tu equipo'
              )
            }
          />
          <Gauge
            icon={HardDrive}
            title="Espacio"
            pct={storagePct ?? 100}
            tone={toneFor(storagePct)}
            delay={0.08}
            center={
              <>
                <span className="text-xl font-bold tabular-nums">{storagePct != null ? `${Math.round(storagePct)}%` : '∞'}</span>
                <span className="text-[10px] text-muted-foreground">usado</span>
              </>
            }
            sub={
              <>
                <b>{formatBytes(data.storageBytes)}</b>
                {data.maxStorageBytes != null ? <> de {formatBytes(data.maxStorageBytes)}</> : ' · sin límite'}
                {storagePct != null && storagePct >= 75 && <span className="block text-xs text-amber-600">Te queda poco espacio</span>}
              </>
            }
          />
          {data.wa && (
            <Gauge
              icon={MessageCircle}
              title="Avisos WhatsApp"
              pct={waPct ?? 100}
              tone={toneFor(waPct)}
              delay={0.12}
              center={
                <>
                  <span className="text-xl font-bold tabular-nums">{data.wa.used}</span>
                  <span className="text-[10px] text-muted-foreground">{data.wa.limit != null ? `de ${data.wa.limit}` : 'sin límite'}</span>
                </>
              }
              sub={
                <>
                  {data.wa.limit != null && data.wa.used >= data.wa.limit ? (
                    <span className="font-medium text-red-600">Llegaste al límite del mes</span>
                  ) : data.wa.limit != null ? (
                    <>Te quedan <b>{data.wa.limit - data.wa.used}</b> este mes</>
                  ) : (
                    'Recordatorios automáticos'
                  )}
                  <span className="block text-xs text-muted-foreground">Se reinicia el {fmt(data.wa.resetsAt)} · no se acumula</span>
                </>
              }
            />
          )}
          {data.ai && (
            <Gauge
              icon={Sparkles}
              title="Pilo IA"
              pct={aiPct ?? 100}
              tone={toneFor(aiPct)}
              delay={0.14}
              center={
                <>
                  <span className="text-xl font-bold tabular-nums">{data.ai.used}</span>
                  <span className="text-[10px] text-muted-foreground">{data.ai.limit != null ? `de ${data.ai.limit}` : 'sin límite'}</span>
                </>
              }
              sub={
                <>
                  {data.ai.limit != null && data.ai.used >= data.ai.limit ? (
                    <span className="font-medium text-red-600">Llegaste al límite del mes</span>
                  ) : data.ai.limit != null ? (
                    <>Te quedan <b>{data.ai.limit - data.ai.used}</b> este mes</>
                  ) : (
                    'Sugerencias con IA en la Bandeja'
                  )}
                  <span className="block text-xs text-muted-foreground">Se reinicia el {fmt(data.ai.resetsAt)} · no se acumula</span>
                  {aiPct != null && aiPct >= 75 && (
                    <button type="button" onClick={() => openChat({ kind: 'SUPPORT' })} className="mt-1 text-xs font-medium text-sky-600 underline-offset-2 hover:underline dark:text-sky-400">
                      Pedir más usos
                    </button>
                  )}
                </>
              }
            />
          )}
          <Gauge
            icon={CalendarClock}
            title={countdown?.kind === 'trial' ? 'Tu prueba' : 'Próximo pago'}
            pct={daysPct}
            tone={daysTone}
            delay={0.16}
            center={
              countdown ? (
                <>
                  <span className="text-xl font-bold tabular-nums">{Math.max(0, countdown.days)}</span>
                  <span className="text-[10px] text-muted-foreground">{countdown.days === 1 ? 'día' : 'días'}</span>
                </>
              ) : (
                <Check className="h-6 w-6 text-emerald-500" />
              )
            }
            sub={
              countdown ? (
                <>
                  {countdown.kind === 'trial' ? 'Termina el' : 'Vence el'} <b>{fmt(countdown.date)}</b>
                  {!free && countdown.kind === 'payment' && <span className="block text-xs text-muted-foreground">{formatMoney(data.price, data.currency)}</span>}
                </>
              ) : (
                free ? 'No tienes pagos pendientes' : 'Sin fecha de pago registrada'
              )
            }
          />
        </div>

        {/* Que incluye y que no */}
        {data.included && (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Lo que incluye tu plan</p>
            <div className="flex flex-wrap gap-1.5">
              {data.included.map((m) => (
                <span key={m} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  <Check className="h-3 w-3" /> {planItemLabel(m)}
                </span>
              ))}
              {data.lockedItems.map((m) => (
                <Link
                  key={m}
                  href={`/mejorar?modulo=${m}`}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-amber-100 hover:text-amber-800 dark:hover:bg-amber-500/15 dark:hover:text-amber-200"
                >
                  <Lock className="h-3 w-3" /> {planItemLabel(m)}
                </Link>
              ))}
            </div>
          </div>
        )}

        {data.hasPlan && (
          <Link href="/cuenta#facturacion" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <Receipt className="h-4 w-4" /> ¿Necesitas factura? Agrega o revisa tus datos fiscales
          </Link>
        )}

        {data.payments.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Últimos pagos</p>
            <ul className="divide-y rounded-lg border text-sm">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {fmt(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method}
                  </span>
                  <span className="flex items-center gap-3">
                    <b className="tabular-nums">{formatMoney(p.amount, p.currency)}</b>
                    <Link href={`/cuenta/recibo/${p.id}`} target="_blank" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      <FileText className="h-3.5 w-3.5" /> Recibo
                    </Link>
                    {p.invoiceUrl && (
                      <a href={p.invoiceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                        <FileCheck2 className="h-3.5 w-3.5" /> Factura
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

