import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import type { Metadata } from 'next';
import { ArrowUpRight, CheckCircle2, Clock, CreditCard, Crown, Download, FileCheck2, Gift, Landmark, Lock, Plane } from 'lucide-react';
import { authOptions } from '@/lib/auth-options';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { accessState, activeDiscount, asBadgeStyle, basePrice, BLOCK_MESSAGES, CORE_MODULES, effectivePrice, formatBytes, formatMoney, MB, PAYMENT_METHOD_LABELS, PLAN_FEATURES, planItemLabel, planModules, seatsPrice, storageLimitMb, storagePrice, STATUS_LABELS, userLimit, aiPacksPrice, AI_PACK_SIZE, type SubscriptionStatus } from '@/lib/plans';
import { PlanBadge } from '@/components/billing/plan-badge';
import { FiscalProfileCard } from '@/components/billing/fiscal-profile-card';
import { discountText } from '@/lib/offer-math';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { ALL_MODULES } from '@/lib/permissions';
import { fmtDate } from '@/components/admin/ui';
import { PayButton, EnterButton, SignOutButton, BackButton } from '@/components/billing/account-actions';
import { PlanChangeRequest, type PlanOption } from '@/components/billing/plan-change-request';
import { cn } from '@/lib/utils';
import { scheduledDeletion } from '@/lib/retention';
import { confirmCheckoutSession, getStripe } from '@/lib/stripe';

// "Mi plan": lo unico que ve una agencia con la cuenta bloqueada (pausada, prueba
// terminada, sin pago). Tambien se llega desde el menu de usuario.

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Mi plan · NIIX' };

export default async function AccountPage(props: { searchParams: Promise<{ pago?: string; session_id?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const user = session?.user as { tenantId?: string; permissions?: string[]; disabled?: boolean; accountBlocked?: string | null } | undefined;
  if (!user?.tenantId) redirect('/login?callbackUrl=/cuenta');
  if (user.disabled) redirect('/login?disabled=1');
  if ((user as { revoked?: boolean }).revoked) redirect('/login?expired=1');

  // Regreso de la pantalla de pago: se confirma con Stripe aqui mismo para que el plan
  // quede activo al instante, aunque el webhook tarde o falle. Solo sesiones de esta agencia.
  let confirmed = false;
  const checkoutId = searchParams.session_id;
  if (searchParams.pago === 'ok' && checkoutId && /^cs_[A-Za-z0-9_]{10,200}$/.test(checkoutId) && getStripe()) {
    try {
      confirmed = await confirmCheckoutSession(checkoutId, user.tenantId);
    } catch (err) {
      console.error('[cuenta] No se pudo confirmar el pago con Stripe:', err instanceof Error ? err.message : err);
    }
  }

  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        name: true,
        storageBytes: true,
        subscription: { include: { plan: true } },
        subscriptionPayments: { orderBy: { paidAt: 'desc' }, take: 12 },
        _count: { select: { users: { where: { deletedAt: null } } } },
      },
    }),
    getPlatformSettings(true),
  ]);
  if (!tenant) redirect('/login');

  const sub = tenant.subscription;
  const plan = sub?.plan ?? null;
  const state = accessState(sub, settings);
  const isAdmin = can(user.permissions ?? [], 'configuracion');
  const payByCard = Boolean(sub && sub.billingMode === 'STRIPE' && stripeActive(settings) && effectivePrice(sub) > 0);
  const payByTransfer = Boolean(sub && sub.billingMode === 'MANUAL' && settings.billingEnabled && settings.manualEnabled);
  const modules = plan ? new Set<string>([...CORE_MODULES, ...(planModules(sub) ?? [])]) : new Set<string>([...ALL_MODULES, ...PLAN_FEATURES]);
  const paidOk = searchParams.pago === 'ok';
  const discount = sub ? activeDiscount(sub) : null;
  // Consultas independientes en paralelo (antes iban una tras otra)
  const [deleteAt, salePlans, fiscalProfile] = await Promise.all([
    state.blocked === 'canceled' && sub?.canceledAt ? scheduledDeletion(user.tenantId, sub.canceledAt) : Promise.resolve(null),
    // Otros planes a la venta: para "Cambiar de plan" y saber si hay uno mas alto
    prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceMonthly: 'asc' },
      select: { id: true, name: true, priceMonthly: true, currency: true },
    }),
    isAdmin ? prisma.fiscalProfile.findUnique({ where: { tenantId: user.tenantId }, select: { id: true } }) : Promise.resolve(null),
  ]);
  const currentPrice = plan?.priceMonthly ?? 0;
  const hasHigherPlan = salePlans.some((p) => p.priceMonthly > currentPrice);
  const otherPlans: PlanOption[] = salePlans
    .filter((p) => p.id !== plan?.id)
    .map((p) => ({ id: p.id, name: p.name, priceText: `${formatMoney(p.priceMonthly, p.currency)}/mes`, up: p.priceMonthly > currentPrice }));
  const wantsInvoice = isAdmin && Boolean(fiscalProfile);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-8 dark:from-slate-950 dark:to-slate-900">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="flex items-center gap-2 font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white">
              <Plane className="h-5 w-5" />
            </span>
            NIIX
          </Link>
          {state.blocked ? <SignOutButton /> : <BackButton />}
        </div>

        <div>
          <h1 className="text-2xl font-bold">Mi plan</h1>
          <p className="text-muted-foreground">{tenant.name}</p>
        </div>

        {paidOk && (
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              {confirmed && !state.blocked && sub?.status !== 'PAST_DUE' ? (
                <>
                  <b>¡Pago recibido!</b> Tu plan ya está activo. Abajo tienes tu recibo.
                </>
              ) : (
                <>
                  <b>¡Gracias por tu pago!</b> Stripe lo está confirmando; en unos segundos se activa tu cuenta. Si sigue igual, recarga la página.
                </>
              )}
            </div>
          </div>
        )}

        {state.blocked ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-5 dark:border-red-500/30 dark:bg-red-500/10">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div className="text-sm text-red-900 dark:text-red-100">
                <p className="text-base font-semibold">{BLOCK_MESSAGES[state.blocked]}</p>
                {sub?.pauseReason && <p className="mt-1">Motivo: {sub.pauseReason}</p>}
                {deleteAt ? (
                  <p className="mt-1">
                    Tus datos se guardan hasta el <b>{fmtDate(deleteAt)}</b>; después se borran para siempre. Escríbenos si quieres reactivarla.
                  </p>
                ) : (
                <p className="mt-1">
                  Tus datos están guardados y no se pierde nada.{' '}
                  {state.blocked === 'paused' || state.blocked === 'canceled'
                    ? 'Escríbenos para reactivarla.'
                    : isAdmin
                      ? 'En cuanto se registre tu pago podrás volver a entrar.'
                      : 'Pide a quien administra tu agencia que haga el pago.'}
                </p>
                )}
                {deleteAt && isAdmin && (
                  <a
                    href="/api/account/export?tipo=respaldo"
                    className="mt-3 inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    <Download className="h-4 w-4" /> Descargar mi respaldo
                  </a>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <p className="text-sm">{state.warning ?? 'Tu cuenta está activa.'}</p>
            <EnterButton />
          </div>
        )}

        <section className="rounded-xl border bg-card p-5 shadow-sm">
          {sub && plan ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Tu plan</p>
                  <h2 className="flex items-center gap-2 text-xl font-bold">{plan.name} <PlanBadge name={plan.name} badgeStyle={asBadgeStyle(plan.badgeStyle)} /></h2>
                  <span className="text-xs text-muted-foreground">{STATUS_LABELS[sub.status as SubscriptionStatus] ?? sub.status}</span>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold">{sub.billingMode === 'NONE' ? 'Sin costo' : formatMoney(effectivePrice(sub), plan.currency)}</p>
                  {sub.billingMode !== 'NONE' && <p className="text-xs text-muted-foreground">por {sub.interval === 'YEARLY' ? 'año' : 'mes'}</p>}
                  {discount && sub.billingMode !== 'NONE' && <p className="text-xs text-muted-foreground line-through">{formatMoney(basePrice(sub), plan.currency)}</p>}
                  {sub.extraUsers > 0 && sub.billingMode !== 'NONE' && (
                    <p className="text-xs text-muted-foreground">
                      Incluye {sub.extraUsers} usuario{sub.extraUsers === 1 ? '' : 's'} extra (+{formatMoney(seatsPrice(sub), plan.currency)})
                    </p>
                  )}
                  {sub.extraStorageGb > 0 && sub.billingMode !== 'NONE' && (
                    <p className="text-xs text-muted-foreground">
                      Incluye {sub.extraStorageGb} GB extra (+{formatMoney(storagePrice(sub), plan.currency)})
                    </p>
                  )}
                  {sub.extraAiPacks > 0 && sub.billingMode !== 'NONE' && (
                    <p className="text-xs text-muted-foreground">
                      Incluye {sub.extraAiPacks * AI_PACK_SIZE} usos extra de Pilo IA (+{formatMoney(aiPacksPrice(sub), plan.currency)})
                    </p>
                  )}
                </div>
              </div>
              {discount && sub.billingMode !== 'NONE' && (
                <p className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
                  <Gift className="h-4 w-4 shrink-0" />
                  Tienes {discountText({ discountType: discount.type, discountValue: discount.value })}
                  {discount.endsAt ? ` hasta el ${fmtDate(discount.endsAt)}; después pagas ${formatMoney(basePrice(sub), plan.currency)}.` : '.'}
                </p>
              )}
              {isAdmin && !user.accountBlocked && (
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                  {hasHigherPlan ? (
                    <Link href="/mejorar" className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 hover:underline dark:text-amber-300">
                      <Crown className="h-4 w-4" /> Mejorar mi plan <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-300">
                      <Crown className="h-4 w-4" /> Tienes nuestro plan más completo
                    </span>
                  )}
                  {otherPlans.length > 0 && <PlanChangeRequest plans={otherPlans} periodEnd={sub.currentPeriodEnd?.toISOString() ?? null} />}
                </div>
              )}
              <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                {sub.status === 'TRIAL' && sub.trialEndsAt && (
                  <p className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-sky-600" /> Prueba hasta el {fmtDate(sub.trialEndsAt)}
                  </p>
                )}
                {sub.currentPeriodEnd && sub.billingMode !== 'NONE' && (
                  <p className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-muted-foreground" /> Próximo pago: {fmtDate(sub.currentPeriodEnd)}
                  </p>
                )}
                <p>
                  Usuarios: <b>{tenant._count.users}</b>
                  {userLimit(sub) != null && ` de ${userLimit(sub)}`}
                </p>
                <p>
                  Espacio: <b>{formatBytes(tenant.storageBytes)}</b>
                  {storageLimitMb(sub) != null && ` de ${formatBytes((storageLimitMb(sub) ?? 0) * MB)}`}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-1">
                {[...ALL_MODULES, ...PLAN_FEATURES].map((m) => (
                  <span
                    key={m}
                    className={cn('rounded-md px-1.5 py-0.5 text-[11px]', modules.has(m) ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground line-through')}
                  >
                    {planItemLabel(m)}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Tu agencia tiene todo incluido.</p>
          )}
        </section>

        {(payByCard || payByTransfer) && (
          <section className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="font-semibold">Cómo pagar</h2>
            {payByCard &&
              (isAdmin ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                  <p className="flex items-center gap-2 text-sm">
                    <CreditCard className="h-5 w-5 text-indigo-600" />
                    {sub?.stripeSubscriptionId ? 'Cambia tu tarjeta o descarga tus facturas.' : 'Paga con tarjeta; se cobra solo cada periodo.'}
                  </p>
                  <PayButton label={sub?.stripeSubscriptionId && sub.status !== 'CANCELED' ? 'Administrar pago' : 'Pagar con tarjeta'} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Quien administra tu agencia puede pagar con tarjeta desde esta pantalla.</p>
              ))}
            {payByTransfer && (
              <div className="rounded-lg border p-4 text-sm">
                <p className="mb-2 flex items-center gap-2 font-medium">
                  <Landmark className="h-5 w-5 text-emerald-600" /> Transferencia
                </p>
                {settings.transferInstructions ? (
                  <p className="whitespace-pre-wrap text-muted-foreground">{settings.transferInstructions}</p>
                ) : (
                  <p className="text-muted-foreground">Escríbenos y te compartimos los datos para transferir.</p>
                )}
                {sub && <p className="mt-2">Monto: <b>{formatMoney(effectivePrice(sub), plan?.currency)}</b></p>}
              </div>
            )}
          </section>
        )}

        {tenant.subscriptionPayments.length > 0 && (
          <section className="rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="mb-2 font-semibold">Tus pagos</h2>
            <ul className="divide-y text-sm">
              {tenant.subscriptionPayments.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-2">
                  <span>
                    {fmtDate(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method}
                  </span>
                  <span className="flex items-center gap-3">
                    <b className="tabular-nums">{formatMoney(p.amount, p.currency)}</b>
                    <Link href={`/cuenta/recibo/${p.id}`} target="_blank" className="text-xs text-primary hover:underline">
                      Recibo
                    </Link>
                    {p.invoiceFolio ? (
                      p.invoiceUrl ? (
                        <a href={p.invoiceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                          <FileCheck2 className="h-3.5 w-3.5" /> Factura
                        </a>
                      ) : (
                        <span className="text-xs text-emerald-700 dark:text-emerald-400">Factura {p.invoiceFolio}</span>
                      )
                    ) : (
                      wantsInvoice && <span className="text-xs text-muted-foreground">Factura en proceso</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Datos para facturar (solo quien administra la agencia) */}
        {isAdmin && sub && (
          <div id="facturacion">
            <FiscalProfileCard canEdit={can(user.permissions ?? [], 'configuracion', 'edit')} />
          </div>
        )}
      </div>
    </div>
  );
}
