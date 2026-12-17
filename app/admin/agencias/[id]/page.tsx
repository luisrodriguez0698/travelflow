import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Globe, Mail, MapPin, Phone } from 'lucide-react';
import { prisma, prismaBase } from '@/lib/prisma';
import { securityLabel, securitySeverity } from '@/lib/security-shared';
import { platformAdminOr404 } from '@/lib/platform';
import { accessState, activeDiscount, basePrice, BLOCK_MESSAGES, BILLING_MODE_LABELS, CORE_MODULES, effectivePrice, formatBytes, formatMoney, MB, PAYMENT_METHOD_LABELS, PLAN_FEATURES, planItemLabel, planModules, seatsPrice, storageLimitMb, storagePrice, userLimit, aiPacksPrice, AI_PACK_SIZE, AI_PLAN_ITEM, type BillingMode } from '@/lib/plans';
import { ALL_MODULES } from '@/lib/permissions';
import { getPlatformSettings, isPlatformAdminEmail } from '@/lib/platform-core';
import { LEGACY_MAX_USERS } from '@/lib/plan-limits';
import { aiMonthCostUsd, aiStatus } from '@/lib/ai';
import { campaignQuota } from '@/lib/campaigns';
import { SectionCard, StatusPill, UsageBar, fmtDate, fmtDateTime, fromNow, since } from '@/components/admin/ui';
import { ViewAsButton } from '@/components/admin/view-as-button';
import { ExclusiveInvitationToggle } from '@/components/admin/exclusive-invitation-toggle';
import { MetaOneClickToggle } from '@/components/admin/meta-one-click-toggle';
import { InboxPilotToggle } from '@/components/admin/inbox-pilot-toggle';
import { TenantActions, DeletePaymentButton, DeleteTenantZone, DiscountButton, ExtrasButton, AddonButton, CampaignCreditButton, InvoiceButton, RecomputeStorageButton } from '@/components/admin/tenant-actions';
import { CFDI_USES, TAX_REGIMES, satLabel } from '@/lib/sat';
import { discountText } from '@/lib/offer-math';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-right font-medium">{children}</span>
    </div>
  );
}

export default async function AdminTenantPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  await platformAdminOr404();
  const tenant = await prisma.tenant.findUnique({
    where: { id: params.id },
    include: {
      subscription: { include: { plan: true } },
      users: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true } },
      subscriptionPayments: { orderBy: { paidAt: 'desc' }, take: 50 },
      fiscalProfile: true,
      _count: { select: { clients: true, leads: true, packages: true, suppliers: true, bankAccounts: true, roles: true, raffles: true, specialEvents: true } },
    },
  });
  if (!tenant) notFound();

  const [settings, plans, sales, quotations, lastActivity, logs, source, securityCounts] = await Promise.all([
    getPlatformSettings(true),
    prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }], select: { id: true, name: true, priceMonthly: true, priceYearly: true, currency: true, isActive: true } }),
    prisma.booking.count({ where: { tenantId: tenant.id, type: 'SALE' } }),
    prisma.booking.count({ where: { tenantId: tenant.id, type: 'QUOTATION' } }),
    prisma.auditLog.findFirst({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, userName: true } }),
    prisma.platformAuditLog.findMany({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    // De que enlace con descuento llego (si llego por uno)
    prisma.signupOffer.findFirst({ where: { usedByTenantId: tenant.id }, select: { label: true, discountType: true, discountValue: true, discountMonths: true } }),
    prismaBase.securityEvent.groupBy({
      by: ['type'],
      where: { tenantId: tenant.id, createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      _count: { _all: true },
      orderBy: { _count: { type: 'desc' } },
    }),
  ]);

  const sub = tenant.subscription;
  const plan = sub?.plan ?? null;
  const state = accessState(sub, settings);
  const maxUsers = sub ? userLimit(sub) : LEGACY_MAX_USERS;
  const storageMb = sub ? storageLimitMb(sub) : null;
  const maxStorage = storageMb != null ? storageMb * MB : null;
  const modules = plan ? new Set<string>([...CORE_MODULES, ...(planModules(sub) ?? [])]) : new Set<string>([...ALL_MODULES, ...PLAN_FEATURES]);
  // Pilo IA: uso del mes y costo real aproximado en Claude
  const [ai, aiCost] = plan && modules.has(AI_PLAN_ITEM) ? await Promise.all([aiStatus(tenant.id), aiMonthCostUsd(tenant.id)]) : [null, 0];
  const campaigns = plan && modules.has('campanas') ? await campaignQuota(tenant.id) : null;
  const extras = new Set<string>(sub?.extraModules ?? []);
  const totalPaid = tenant.subscriptionPayments.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="space-y-5">
      <Link href="/admin/agencias" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Agencias
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-bold sm:text-2xl">{tenant.name}</h1>
            <StatusPill status={sub?.status ?? null} blocked={state.blocked} />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1 break-all">
              <Mail className="h-3.5 w-3.5 shrink-0" /> {tenant.email}
            </span>
            <span className="flex items-center gap-1">
              <Phone className="h-3.5 w-3.5" /> {tenant.phone || '—'}
            </span>
            {tenant.address && (
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> {tenant.address}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Con nosotros desde hace {since(tenant.createdAt)} ({fmtDate(tenant.createdAt)}) · Última actividad:{' '}
            {lastActivity ? `${fromNow(lastActivity.createdAt)} (${lastActivity.userName})` : 'sin registro'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
        <ViewAsButton tenantId={tenant.id} allowedUntil={tenant.supportAccessUntil?.toISOString() ?? null} />
        <TenantActions
          tenantId={tenant.id}
          plans={plans}
          sub={
            sub
              ? {
                  planId: sub.planId,
                  status: sub.status,
                  billingMode: sub.billingMode,
                  interval: sub.interval,
                  priceOverride: sub.priceOverride,
                  trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
                  currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
                  notes: sub.notes,
                  hasStripe: Boolean(sub.stripeSubscriptionId),
                  price: effectivePrice(sub),
                }
              : null
          }
        />
        </div>
      </div>

      <ExclusiveInvitationToggle tenantId={tenant.id} initial={tenant.exclusiveInvitation} />
      <InboxPilotToggle tenantId={tenant.id} initial={tenant.inboxPilot} forAll={(await getPlatformSettings()).inboxForAll} />
      <MetaOneClickToggle tenantId={tenant.id} initial={tenant.metaOneClick} />

      {(state.blocked || state.warning || sub?.pauseReason) && (
        <div className={cn('rounded-xl border p-3 text-sm', state.blocked ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200')}>
          {state.blocked ? <b>Ahora no puede entrar al sistema: {BLOCK_MESSAGES[state.blocked]}</b> : state.warning}
          {sub?.pauseReason && <p className="mt-0.5">Motivo de la pausa: {sub.pauseReason}</p>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Suscripción">
          {sub ? (
            <div className="divide-y">
              <Row label="Plan">{plan?.name ?? 'Plan eliminado'}</Row>
              <Row label="Cobro">{BILLING_MODE_LABELS[sub.billingMode as BillingMode] ?? sub.billingMode}</Row>
              <Row label="Precio">
                {sub.billingMode === 'NONE' ? 'Sin costo' : `${formatMoney(effectivePrice(sub), plan?.currency)} / ${sub.interval === 'YEARLY' ? 'año' : 'mes'}`}
                {sub.priceOverride != null && <span className="ml-1 text-xs text-indigo-600">(especial)</span>}
              </Row>
              <Row label="Descuento">
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  {activeDiscount(sub) ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {discountText({ discountType: sub.discountType!, discountValue: sub.discountValue! })}
                      {sub.discountEndsAt ? ` hasta ${fmtDate(sub.discountEndsAt)}` : ' (siempre)'}
                      <span className="block text-[11px] text-muted-foreground">Precio normal: {formatMoney(basePrice(sub), plan?.currency)}</span>
                    </span>
                  ) : (
                    'Ninguno'
                  )}
                  <DiscountButton
                    tenantId={tenant.id}
                    current={
                      activeDiscount(sub)
                        ? { type: sub.discountType as 'PERCENT' | 'AMOUNT', value: sub.discountValue!, endsAt: sub.discountEndsAt?.toISOString() ?? null }
                        : null
                    }
                  />
                </span>
              </Row>
              <Row label="Usuarios extra">
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  {sub.extraUsers > 0 ? (
                    <span>
                      {sub.extraUsers} × {formatMoney(sub.extraUserPrice, plan?.currency)}
                      <span className="block text-[11px] text-muted-foreground">+{formatMoney(seatsPrice(sub), plan?.currency)} / {sub.interval === 'YEARLY' ? 'año' : 'mes'}</span>
                    </span>
                  ) : (
                    'Ninguno'
                  )}
                  <AddonButton kind="users" tenantId={tenant.id} qty={sub.extraUsers} unitPrice={sub.extraUserPrice} planAmount={plan?.maxUsers ?? null} currency={plan?.currency ?? 'MXN'} yearly={sub.interval === 'YEARLY'} />
                </span>
              </Row>
              <Row label="Espacio extra">
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  {sub.extraStorageGb > 0 ? (
                    <span>
                      {sub.extraStorageGb} GB × {formatMoney(sub.extraStoragePrice, plan?.currency)}
                      <span className="block text-[11px] text-muted-foreground">+{formatMoney(storagePrice(sub), plan?.currency)} / {sub.interval === 'YEARLY' ? 'año' : 'mes'}</span>
                    </span>
                  ) : (
                    'Ninguno'
                  )}
                  <AddonButton kind="storage" tenantId={tenant.id} qty={sub.extraStorageGb} unitPrice={sub.extraStoragePrice} planAmount={plan?.maxStorageMb != null ? plan.maxStorageMb / 1024 : null} currency={plan?.currency ?? 'MXN'} yearly={sub.interval === 'YEARLY'} />
                </span>
              </Row>
              {ai && (
                <Row label="Pilo IA">
                  <span className="inline-flex flex-wrap items-center justify-end gap-2">
                    <span className="text-right">
                      {ai.used.toLocaleString('es-MX')} de {ai.limit != null ? ai.limit.toLocaleString('es-MX') : 'sin límite'} este mes
                      <span className="block text-[11px] text-muted-foreground">
                        Costo en Claude ≈ US${aiCost.toFixed(2)}
                        {sub.extraAiPacks > 0 && ` · +${sub.extraAiPacks * AI_PACK_SIZE} extra (+${formatMoney(aiPacksPrice(sub), plan?.currency)} / ${sub.interval === 'YEARLY' ? 'año' : 'mes'})`}
                      </span>
                    </span>
                    <AddonButton kind="ai" tenantId={tenant.id} qty={sub.extraAiPacks} unitPrice={sub.extraAiPackPrice} planAmount={plan?.maxAiRequests ?? null} currency={plan?.currency ?? 'MXN'} yearly={sub.interval === 'YEARLY'} />
                  </span>
                </Row>
              )}
              {campaigns && (
                <Row label="Campañas">
                  <span className="inline-flex flex-wrap items-center justify-end gap-2">
                    <span className="text-right">
                      {campaigns.used.toLocaleString('es-MX')} de {campaigns.limit != null ? campaigns.limit.toLocaleString('es-MX') : 'sin límite'} contactos este mes
                      {campaigns.extra > 0 && <span className="block text-[11px] text-muted-foreground">Incluye +{campaigns.extra.toLocaleString('es-MX')} extra</span>}
                    </span>
                    {campaigns.limit != null && <CampaignCreditButton tenantId={tenant.id} />}
                  </span>
                </Row>
              )}
              <Row label="Inició">{fmtDate(sub.startedAt)}</Row>
              {source && <Row label="Llegó con enlace">{`${source.label || 'Sin nombre'} · ${discountText(source)}`}</Row>}
              {sub.trialEndsAt && <Row label="Prueba hasta">{fmtDate(sub.trialEndsAt)}</Row>}
              <Row label="Próximo cobro">{sub.currentPeriodEnd ? `${fmtDate(sub.currentPeriodEnd)} (${fromNow(sub.currentPeriodEnd)})` : '—'}</Row>
              <Row label="Total pagado">{formatMoney(totalPaid, plan?.currency)}</Row>
              {sub.stripeCustomerId && <Row label="Stripe">{sub.stripeSubscriptionId ? 'Suscripción vinculada' : 'Cliente creado, sin pagar'}</Row>}
              {sub.notes && <p className="whitespace-pre-wrap pt-2 text-xs text-muted-foreground">{sub.notes}</p>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sin plan: se registró antes de los planes. Tiene todo incluido, hasta {LEGACY_MAX_USERS} usuarios, y no se le cobra. Asígnale un plan con «Editar
              suscripción».
            </p>
          )}
        </SectionCard>

        <SectionCard title="Uso y límites">
          <div className="space-y-4">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Usuarios</p>
              <UsageBar used={tenant.users.length} max={maxUsers} label={maxUsers != null ? `${tenant.users.length} de ${maxUsers}` : `${tenant.users.length} (sin límite)`} />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Espacio (archivos e imágenes)</span>
                <RecomputeStorageButton tenantId={tenant.id} />
              </div>
              <UsageBar
                used={tenant.storageBytes}
                max={maxStorage}
                label={maxStorage != null ? `${formatBytes(tenant.storageBytes)} de ${formatBytes(maxStorage)}` : `${formatBytes(tenant.storageBytes)} (sin límite)`}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Calculado {tenant.storageCheckedAt ? fromNow(tenant.storageCheckedAt) : 'aún no'} · Máx. por archivo: {plan?.maxFileMb != null ? `${plan.maxFileMb} MB` : 'sin límite'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-3">
              {[
                ['Ventas', sales],
                ['Cotizaciones', quotations],
                ['Clientes', tenant._count.clients],
                ['Prospectos', tenant._count.leads],
                ['Proveedores', tenant._count.suppliers],
                ['Paquetes', tenant._count.packages],
              ].map(([label, n]) => (
                <div key={label} className="rounded-lg bg-muted/50 p-2">
                  <p className="text-base font-bold tabular-nums">{n}</p>
                  <p className="text-muted-foreground">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Configuración">
          <div className="divide-y">
            <Row label="Subdominio">{tenant.subdomain || '—'}</Row>
            <Row label="Dominio propio">
              {tenant.customDomain ? (
                <span className="inline-flex items-center gap-1">
                  <Globe className="h-3.5 w-3.5" />
                  {tenant.customDomain} {tenant.customDomainVerifiedAt ? '✓' : '(pendiente)'}
                </span>
              ) : (
                '—'
              )}
            </Row>
            <Row label="Plantilla de página">{tenant.landingTemplate}</Row>
            <Row label="Logo">{tenant.logo ? 'Sí' : 'No'}</Row>
            <Row label="Roles">{tenant._count.roles}</Row>
            <Row label="Cuentas de banco">{tenant._count.bankAccounts}</Row>
            <Row label="Rifas / eventos">
              {tenant._count.raffles} / {tenant._count.specialEvents}
            </Row>
          </div>
          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Módulos y funciones que tiene {extras.size > 0 && <span className="text-violet-600">· morado = regalo fuera del plan</span>}</p>
              {sub && plan && <ExtrasButton tenantId={tenant.id} planModules={plan.modules} extras={sub.extraModules} />}
            </div>
            <div className="flex flex-wrap gap-1">
              {[...ALL_MODULES, ...PLAN_FEATURES].map((m) => (
                <span
                  key={m}
                  className={cn(
                    'rounded-md px-1.5 py-0.5 text-[11px]',
                    extras.has(m) && !plan?.modules.includes(m)
                      ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300'
                      : modules.has(m)
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground line-through'
                  )}
                >
                  {planItemLabel(m)}
                </span>
              ))}
            </div>
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title={`Usuarios (${tenant.users.length})`}>
          <ul className="-my-2 divide-y">
            {tenant.users.map((u, i) => (
              <li key={u.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {u.name || u.email}
                    {i === 0 && <span className="ml-1.5 rounded bg-indigo-100 px-1 text-[10px] text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">Dueño</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-muted-foreground">
                  {u.role}
                  {!u.isActive && <span className="block text-red-600">Desactivado</span>}
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>

        <SectionCard title="Pagos">
          {tenant.subscriptionPayments.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Sin pagos registrados.</p>
          ) : (
            <ul className="-my-2 divide-y">
              {tenant.subscriptionPayments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {fmtDate(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method}
                      {p.reference ? ` · ${p.reference}` : ''}
                      {p.periodEnd ? ` · cubre hasta ${fmtDate(p.periodEnd)}` : ''}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {p.receiptUrl && (
                      <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">
                        Factura Stripe
                      </a>
                    )}
                    {(tenant.fiscalProfile || p.invoiceFolio) && <InvoiceButton tenantId={tenant.id} paymentId={p.id} folio={p.invoiceFolio} url={p.invoiceUrl} compact />}
                    {!p.stripeInvoiceId && <DeletePaymentButton tenantId={tenant.id} paymentId={p.id} />}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {tenant.fiscalProfile && (
        <SectionCard title="Datos de facturación">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">RFC</dt>
              <dd className="select-all font-mono font-medium">{tenant.fiscalProfile.rfc}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Razón social</dt>
              <dd className="select-all font-medium">{tenant.fiscalProfile.legalName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Régimen</dt>
              <dd>{satLabel(TAX_REGIMES, tenant.fiscalProfile.taxRegime)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Uso CFDI · C.P.</dt>
              <dd>
                {satLabel(CFDI_USES, tenant.fiscalProfile.cfdiUse)} · <span className="select-all">{tenant.fiscalProfile.zipCode}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Enviar a</dt>
              <dd className="select-all break-all">{tenant.fiscalProfile.email}</dd>
            </div>
          </dl>
        </SectionCard>
      )}

      <SectionCard
        title="Seguridad (30 días)"
        action={
          <Link href={`/admin/seguridad?range=30d&tenant=${tenant.id}`} className="text-xs text-primary hover:underline">
            Ver eventos
          </Link>
        }
      >
        {securityCounts.length === 0 ? (
          <p className="py-2 text-center text-sm text-muted-foreground">Sin eventos de seguridad.</p>
        ) : (
          <div className="flex flex-wrap gap-2 text-sm">
            {securityCounts.map((c) => (
              <Link
                key={c.type}
                href={`/admin/seguridad?range=30d&tenant=${tenant.id}&type=${c.type}`}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs hover:border-primary/50',
                  securitySeverity(c.type) === 'critical' && 'border-red-300 text-red-700 dark:border-red-500/40 dark:text-red-300',
                  securitySeverity(c.type) === 'warning' && 'border-amber-300 text-amber-800 dark:border-amber-500/40 dark:text-amber-300'
                )}
              >
                {securityLabel(c.type)} · <b className="tabular-nums">{c._count._all}</b>
              </Link>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Cambios hechos desde la plataforma">
        {logs.length === 0 ? (
          <p className="py-2 text-center text-sm text-muted-foreground">Sin cambios todavía.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-col gap-x-3 border-b pb-1.5 last:border-0 sm:flex-row sm:border-0 sm:pb-0">
                <span className="shrink-0 text-muted-foreground sm:w-36">{fmtDateTime(l.createdAt)}</span>
                <span className="font-medium">{l.action}</span>
                <span className="truncate text-muted-foreground">{l.actorEmail}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <DeleteTenantZone
        tenantId={tenant.id}
        name={tenant.name}
        hasStripe={Boolean(sub?.stripeSubscriptionId)}
        protectedReason={tenant.users.some((u) => isPlatformAdminEmail(u.email)) ? 'Es tu propia agencia (tiene una cuenta de administrador de la plataforma): no se puede eliminar desde aquí.' : null}
        summary={[
          { label: 'Usuarios', value: tenant.users.length },
          { label: 'Ventas', value: sales },
          { label: 'Cotizaciones', value: quotations },
          { label: 'Clientes', value: tenant._count.clients },
          { label: 'Paquetes', value: tenant._count.packages },
          { label: 'Pagos del plan', value: tenant.subscriptionPayments.length },
          { label: 'Archivos', value: formatBytes(tenant.storageBytes) },
          { label: 'Proveedores', value: tenant._count.suppliers },
        ]}
      />
    </div>
  );
}
