'use client';

import Link from 'next/link';
import { AlertCircle, ChevronRight, Clock, DollarSign, PlaneTakeoff, TrendingDown, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { motion } from 'framer-motion';
import { AnimatedNumber } from '@/components/animated-number';
import { InfoHint } from '@/components/info-hint';
import { cn } from '@/lib/utils';

interface MetricsCardsProps {
  metrics: {
    monthlySales: number;
    salesCount: number;
    /** Ventas cuyo viaje sale en los proximos 7 dias */
    departingSoon: number;
    /** Lo que falta por cobrar de los pagos que vencen de hoy a 7 dias */
    upcomingAmount: number;
    upcomingCount: number;
    upcomingClients: number;
    /** Lo que falta por cobrar de los pagos ya vencidos (igual que la Torre de control) */
    overdueAmount: number;
    overdueClients: number;
    /** Mes pasado, para la flecha de tendencia */
    prevMonthlySales?: number;
    prevSalesCount?: number;
    /** p. ej. "vs 1–24 oct" */
    prevLabel?: string;
  };
}

/** "▲ 12% vs mes pasado" (null si el mes pasado fue 0: no hay contra que comparar) */
function trendOf(current: number, prev?: number) {
  if (prev === undefined || prev <= 0) return null;
  const pct = ((current - prev) / prev) * 100;
  return { pct, up: pct >= 0 };
}

const money = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Los 4 numeros que importan cada dia. Cada tarjeta lleva a donde se actua:
 * ventas, Torre de control (cobrar) y calendario (viajes que salen).
 */
export function MetricsCards({ metrics }: MetricsCardsProps) {
  const cards = [
    {
      title: 'Ventas del mes',
      hint: 'Lo vendido este mes (precio de venta, sin canceladas) y cuántas ventas son. La flecha compara contra los mismos días del mes pasado.',
      value: metrics.monthlySales ?? 0,
      format: money,
      sub: plural(metrics.salesCount ?? 0, 'venta', 'ventas'),
      icon: DollarSign,
      color: 'from-green-500 to-emerald-500',
      trend: trendOf(metrics.monthlySales ?? 0, metrics.prevMonthlySales),
      href: '/sales',
      alert: false,
    },
    {
      title: 'Por cobrar en 7 días',
      hint: 'Lo que tus clientes deben pagar de hoy a 7 días y aún no entra. Mándales recordatorio desde «Qué hago hoy» o la Torre de control.',
      value: metrics.upcomingAmount ?? 0,
      format: money,
      sub: metrics.upcomingCount ? `${plural(metrics.upcomingCount, 'pago', 'pagos')} · ${plural(metrics.upcomingClients, 'venta', 'ventas')}` : 'Nada vence esta semana',
      icon: Clock,
      color: 'from-orange-500 to-yellow-500',
      trend: null,
      href: '/sales/tower',
      alert: false,
    },
    {
      title: 'Vencido',
      hint: 'Lo que tus clientes ya debían haber pagado y sigue pendiente. Es el mismo número de la Torre de control: empieza a cobrar por aquí.',
      value: metrics.overdueAmount ?? 0,
      format: money,
      sub: metrics.overdueClients ? `${plural(metrics.overdueClients, 'venta', 'ventas')} por cobrar` : 'Todo al corriente 🎉',
      icon: AlertCircle,
      color: 'from-red-500 to-rose-500',
      trend: null,
      href: '/sales/tower',
      alert: (metrics.overdueAmount ?? 0) > 0,
    },
    {
      title: 'Viajan en 7 días',
      hint: 'Ventas cuyo viaje sale de hoy a 7 días. Revisa que estén pagadas, con proveedor confirmado y documentos listos.',
      value: metrics.departingSoon ?? 0,
      format: undefined as ((n: number) => string) | undefined,
      sub: metrics.departingSoon ? 'Revisa que todo esté listo' : 'Nadie sale esta semana',
      icon: PlaneTakeoff,
      color: 'from-sky-500 to-blue-500',
      trend: null,
      href: '/calendar',
      alert: false,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {cards.map((card, index) => (
        <motion.div key={card.title} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.08 }}>
          <Card
            className={cn(
              'group relative h-full p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg sm:p-5',
              card.alert && 'border-red-200 dark:border-red-900/60'
            )}
          >
            {/* Toda la tarjeta lleva a donde se actua */}
            <Link href={card.href} aria-label={`Ir a ${card.title}`} className="absolute inset-0 z-0 rounded-[inherit]" />
            <div className="pointer-events-none relative flex flex-col-reverse items-start justify-between gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <p className="mb-1 flex items-center gap-1 text-xs leading-tight text-muted-foreground sm:mb-2 sm:text-sm">
                  {card.title}
                  <span className="pointer-events-auto relative z-10">
                    <InfoHint title={card.title}>
                      <p>{card.hint}</p>
                    </InfoHint>
                  </span>
                </p>
                <h3 className={cn('text-lg font-bold tabular-nums sm:text-2xl', card.alert ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
                  <AnimatedNumber value={card.value} format={card.format} />
                </h3>
                <p className="mt-0.5 flex items-center gap-0.5 truncate text-[11px] text-muted-foreground sm:text-xs">
                  {card.sub}
                  <ChevronRight className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                </p>
                {card.trend && (
                  <motion.p
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.5 + index * 0.08 }}
                    className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${card.trend.up ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                  >
                    {card.trend.up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                    {card.trend.up ? '+' : ''}
                    {Math.round(card.trend.pct)}%<span className="truncate font-normal text-muted-foreground">{metrics.prevLabel ?? 'vs mes pasado'}</span>
                  </motion.p>
                )}
              </div>
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br shadow-md sm:h-11 sm:w-11 ${card.color}`}>
                <card.icon className="h-4 w-4 text-white sm:h-5 sm:w-5" />
              </div>
            </div>
          </Card>
        </motion.div>
      ))}
    </div>
  );
}
