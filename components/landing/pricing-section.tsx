'use client';

import { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Check, Sparkles } from 'lucide-react';
import type { PublicPlan } from '@/lib/public-plans';
import { activePromo, AI_PLAN_ITEM, CORE_MODULES, formatMoney, planItemLabel } from '@/lib/plans';
import { PlaneMascot } from '@/components/plane-mascot';
import type { ModulePermission } from '@/lib/permissions';
import { cn } from '@/lib/utils';

// Precios: salen de los planes activos y visibles de /admin/planes.
// Sin planes (o con la seccion apagada) no se muestra nada.

const storageText = (mb: number) => (mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

function planPoints(p: PublicPlan): string[] {
  if (p.features.length > 0) return p.features;
  // Sin lista escrita: se arma con lo que incluye
  const points = [
    p.maxUsers != null ? `Hasta ${p.maxUsers} usuario${p.maxUsers === 1 ? '' : 's'}` : 'Usuarios ilimitados',
    p.maxStorageMb != null ? `${storageText(p.maxStorageMb)} para archivos e imágenes` : 'Espacio ilimitado',
  ];
  if (p.modules.includes('omnicanal')) {
    points.push(p.maxWaMessages != null ? `${p.maxWaMessages.toLocaleString('es-MX')} recordatorios de WhatsApp al mes` : 'Recordatorios de WhatsApp ilimitados');
  }
  // Pilo IA va en su propio recuadro destacado
  const modules = p.modules.filter((m) => !CORE_MODULES.includes(m as ModulePermission) && m !== AI_PLAN_ITEM);
  return [...points, ...modules.map((m) => planItemLabel(m))];
}

export function PricingSection({ plans }: { plans: PublicPlan[] }) {
  const hasYearly = plans.some((p) => p.priceYearly != null);
  const [yearly, setYearly] = useState(false);
  if (plans.length === 0) return null;

  return (
    <section id="precios" className="relative overflow-hidden py-24">
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-24 h-96 w-[42rem] -translate-x-1/2 rounded-full bg-gradient-to-r from-blue-400/15 via-indigo-400/15 to-fuchsia-400/15 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-100px' }} transition={{ duration: 0.5 }} className="text-center">
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl">Planes para tu agencia</h2>
          <p className="mx-auto mt-3 max-w-2xl text-gray-600 dark:text-gray-400">Elige el que va con tu forma de trabajar. Puedes cambiarlo cuando quieras.</p>
          {hasYearly && (
            <div className="mt-6 inline-flex rounded-full border border-gray-200 bg-white p-1 text-sm shadow-sm dark:border-gray-800 dark:bg-gray-900">
              {[false, true].map((y) => (
                <button
                  key={String(y)}
                  type="button"
                  onClick={() => setYearly(y)}
                  className={cn('rounded-full px-4 py-1.5 font-medium transition-colors', yearly === y ? 'bg-blue-600 text-white' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400')}
                >
                  {y ? 'Anual' : 'Mensual'}
                </button>
              ))}
            </div>
          )}
        </motion.div>

        <div className={cn('mt-12 grid gap-6', plans.length === 1 ? 'mx-auto max-w-sm' : plans.length === 2 ? 'mx-auto max-w-3xl md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3')}>
          {plans.map((p, i) => {
            const showYearly = yearly && p.priceYearly != null;
            const price = showYearly ? p.priceYearly! : p.priceMonthly;
            const promo = showYearly ? null : activePromo(p);
            const saving = p.priceYearly != null && p.priceMonthly > 0 ? Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100) : 0;
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.5, delay: i * 0.08 }}
                whileHover={{ y: -6 }}
                className={cn(
                  'relative flex flex-col rounded-2xl border bg-white p-7 shadow-sm transition-shadow hover:shadow-xl dark:bg-gray-900',
                  p.highlighted
                    ? 'border-transparent bg-gradient-to-b from-blue-600 to-indigo-700 text-white shadow-2xl shadow-blue-500/30 lg:scale-105 dark:from-blue-600 dark:to-indigo-700'
                    : 'border-gray-200 dark:border-gray-800'
                )}
              >
                {(p.badge || p.highlighted) && (
                  <span
                    className={cn(
                      'absolute -top-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold',
                      p.highlighted ? 'bg-amber-400 text-amber-950' : 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                    )}
                  >
                    <Sparkles className="h-3 w-3" /> {p.badge || 'Recomendado'}
                  </span>
                )}
                <h3 className={cn('text-xl font-bold', !p.highlighted && 'text-gray-900 dark:text-white')}>{p.name}</h3>
                {p.description && <p className={cn('mt-1 text-sm', p.highlighted ? 'text-blue-100' : 'text-gray-600 dark:text-gray-400')}>{p.description}</p>}
                <div className="mt-5">
                  {promo && (
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                      <span className={cn('line-through', p.highlighted ? 'text-blue-200' : 'text-gray-400')}>Antes {formatMoney(promo.before, p.currency)}</span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', p.highlighted ? 'bg-amber-400 text-amber-950' : 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300')}>
                        {promo.label ? `${promo.label} · -${promo.percent}%` : `-${promo.percent}%`}
                      </span>
                    </div>
                  )}
                  <span className={cn('text-4xl font-black', !p.highlighted && 'text-gray-900 dark:text-white')}>{formatMoney(price, p.currency)}</span>
                  <span className={cn('text-sm', p.highlighted ? 'text-blue-100' : 'text-gray-500')}> /{showYearly ? 'año' : 'mes'}</span>
                  {promo?.endsAt && <p className={cn('mt-1 text-xs font-medium', p.highlighted ? 'text-amber-300' : 'text-rose-600')}>Termina el {promo.endsAt.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' })}</p>}
                  {showYearly && saving > 0 && <p className={cn('mt-1 text-xs font-medium', p.highlighted ? 'text-amber-300' : 'text-emerald-600')}>Ahorras {saving}%</p>}
                  {p.trialDays > 0 && <p className={cn('mt-1 text-xs', p.highlighted ? 'text-blue-100' : 'text-gray-500')}>{p.trialDays} días de prueba</p>}
                </div>
                {p.modules.includes(AI_PLAN_ITEM) && (
                  <div
                    className={cn(
                      'mt-5 flex items-center gap-3 rounded-2xl p-3 ring-1',
                      p.highlighted ? 'bg-white/10 ring-white/25' : 'bg-gradient-to-r from-sky-50 to-blue-50 ring-sky-200 dark:from-sky-500/10 dark:to-blue-500/10 dark:ring-sky-500/30'
                    )}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm">
                      <PlaneMascot size={34} mood="wave" />
                    </span>
                    <div className="min-w-0 text-left">
                      <p className={cn('flex items-center gap-1 text-sm font-bold', p.highlighted ? 'text-white' : 'text-sky-900 dark:text-sky-100')}>
                        Pilo IA incluido <Sparkles className={cn('h-3.5 w-3.5', p.highlighted ? 'text-amber-300' : 'text-sky-500')} />
                      </p>
                      <p className={cn('text-xs leading-snug', p.highlighted ? 'text-blue-100' : 'text-sky-800/80 dark:text-sky-200/80')}>
                        Te sugiere qué contestar en WhatsApp con tus paquetes y precios reales
                        {p.maxAiRequests != null ? ` · ${p.maxAiRequests.toLocaleString('es-MX')} usos al mes` : ''}
                      </p>
                    </div>
                  </div>
                )}
                <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                  {planPoints(p).map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className={cn('mt-0.5 h-4 w-4 shrink-0', p.highlighted ? 'text-amber-300' : 'text-blue-600')} />
                      <span className={p.highlighted ? 'text-white' : 'text-gray-700 dark:text-gray-300'}>
                        {f}
                        {/chat/i.test(f) && (
                          <span className={cn('ml-1.5 inline-flex rounded-full px-1.5 py-px align-middle text-[10px] font-bold', p.highlighted ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300')}>
                            Nuevo
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={`/register?plan=${p.id}${showYearly ? '&periodo=anual' : ''}`}
                  className={cn(
                    'mt-7 inline-flex items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition-all',
                    p.highlighted ? 'bg-white text-blue-700 hover:bg-blue-50' : 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white hover:shadow-lg hover:shadow-blue-500/30'
                  )}
                >
                  {p.trialDays > 0 ? 'Empezar prueba' : 'Elegir plan'}
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
