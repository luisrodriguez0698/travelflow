import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { ArrowLeft, Check, Lock, Sparkles } from 'lucide-react';
import { authOptions } from '@/lib/auth-options';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { activePromo, asBadgeStyle, effectivePrice, formatMoney, PLAN_ITEMS, planItemLabel, type SessionPlan } from '@/lib/plans';
import { selfUpgradeBlocker } from '@/lib/plan-change';
import { SelfUpgradeButton } from '@/components/billing/self-upgrade-button';
import { PlanBadge } from '@/components/billing/plan-badge';
import { UpgradeRequestButton } from '@/components/billing/upgrade-request-button';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Mejora tu plan · NIIX' };

// Que se gana en cada seccion (texto para convencer, corto)
const PITCH: Record<string, string> = {
  web: 'Tu propia página con tus hoteles y paquetes, con tu dominio y tu marca. Tus clientes cotizan desde ahí.',
  comisiones: 'Calcula comisiones y sueldos de tu equipo sin hojas de cálculo.',
  gastos: 'Controla renta, luz e internet y conoce tu utilidad real del mes.',
  rifas: 'Organiza rifas para tus clientes y llena tus salidas.',
  eventos: 'Eventos con invitación digital y confirmación de asistencia.',
  bancos: 'Tus cuentas, ingresos y egresos en un solo lugar.',
  proveedores: 'Lo que les debes a tus proveedores, sin olvidar ningún pago.',
  prospectos: 'Nunca pierdas a alguien que preguntó por un viaje.',
};

export default async function UpgradePage(props: { searchParams: Promise<{ modulo?: string; plan?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const user = session?.user as { tenantId?: string; permissions?: string[]; plan?: SessionPlan | null } | undefined;
  if (!user?.tenantId) redirect('/login');

  const modulo = searchParams.modulo && PLAN_ITEMS.includes(searchParams.modulo) ? searchParams.modulo : null;
  const isAdmin = can(user.permissions ?? [], 'configuracion');
  const current = user.plan ?? null;

  // Planes a la venta que incluyen lo que quiere (del mas barato al mas caro)
  const [plans, sub] = await Promise.all([
    prisma.plan.findMany({
      where: { isActive: true, ...(modulo ? { modules: { has: modulo } } : {}) },
      orderBy: [{ priceMonthly: 'asc' }],
      select: { id: true, name: true, description: true, priceMonthly: true, priceYearly: true, isActive: true, currency: true, features: true, modules: true, badgeStyle: true, maxUsers: true, maxStorageMb: true, maxFileMb: true, compareAtPrice: true, promoLabel: true, promoStartsAt: true, promoEndsAt: true },
    }),
    prisma.subscription.findUnique({ where: { tenantId: user.tenantId }, include: { plan: true } }),
  ]);
  const currentPrice = sub?.plan?.priceMonthly ?? 0;
  // Sin modulo: el siguiente plan por encima del suyo
  // ?plan=ID (desde "Cambiar de plan" en Mi plan): ese plan, si es de subida
  const chosen = searchParams.plan ? plans.find((p) => p.id === searchParams.plan && p.priceMonthly > currentPrice) : undefined;
  const target = (chosen ?? (modulo ? plans.find((p) => p.id !== sub?.planId) : plans.find((p) => p.priceMonthly > currentPrice))) ?? null;
  const canSelfUpgrade = Boolean(target && sub && can(user.permissions ?? [], 'configuracion', 'edit') && !selfUpgradeBlocker(sub, target));
  const newPrice = target && sub ? formatMoney(effectivePrice({ ...sub, plan: target, priceOverride: null }), target.currency) + (sub.interval === 'YEARLY' ? ' al año' : ' al mes') : '';
  const label = modulo ? planItemLabel(modulo) : 'Más funciones';
  const promo = target ? activePromo(target) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Inicio
      </Link>

      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 p-8 text-white shadow-2xl">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-amber-400/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-200 ring-1 ring-white/15">
            <Lock className="h-3.5 w-3.5" /> No viene en tu plan{current ? ` ${current.name}` : ''}
          </span>
          <h1 className="mt-4 text-3xl font-bold sm:text-4xl">{label}</h1>
          <p className="mt-2 max-w-xl text-white/75">{(modulo && PITCH[modulo]) || 'Desbloquea más herramientas para tu agencia.'}</p>

          {target ? (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span className="text-sm text-white/70">Disponible en</span>
              <PlanBadge name={target.name} badgeStyle={asBadgeStyle(target.badgeStyle)} size="md" />
              <span className="text-sm text-white/70">
                desde <b className="text-white">{formatMoney(target.priceMonthly, target.currency)}</b>/mes
              </span>
            </div>
          ) : (
            <p className="mt-6 text-sm text-white/70">{modulo ? 'Por ahora ningún plan incluye esta función. Escríbenos si te interesa.' : 'Ya tienes nuestro plan más completo. 🎉'}</p>
          )}
        </div>
      </div>

      {target && (
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <Sparkles className="h-5 w-5 text-amber-500" /> Plan {target.name}
              </h2>
              {target.description && <p className="text-sm text-muted-foreground">{target.description}</p>}
            </div>
            <div className="text-right">
              {promo && (
                <p className="flex items-center justify-end gap-2 text-sm">
                  <span className="text-muted-foreground line-through">{formatMoney(promo.before, target.currency)}</span>
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{promo.label ? `${promo.label} · -${promo.percent}%` : `-${promo.percent}%`}</span>
                </p>
              )}
              <p className="text-2xl font-bold">
                {formatMoney(target.priceMonthly, target.currency)}
                <span className="text-sm font-normal text-muted-foreground">/mes</span>
              </p>
            </div>
          </div>

          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {(target.features.length ? target.features : target.modules.map(planItemLabel)).map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> {f}
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-5">
            {isAdmin ? (
              <>
                {canSelfUpgrade ? (
                  <SelfUpgradeButton planId={target.id} planName={target.name} priceText={newPrice} />
                ) : (
                  <UpgradeRequestButton planId={target.id} planName={target.name} modulo={modulo ?? undefined} />
                )}
                <Link href="/cuenta" className="text-sm text-muted-foreground hover:text-foreground hover:underline">
                  Ver mi plan actual
                </Link>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Pídele al administrador de tu agencia que mejore el plan para usar esta sección.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
