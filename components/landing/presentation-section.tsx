'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { BedDouble, Check, MapPin, MonitorPlay, Plane, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

// Seccion de la landing: la presentacion de la cotizacion frente al cliente.
// Maqueta que avanza sola (como la real: portada, hotel, itinerario y precio).
// Sin fotos externas: degradados, para que cargue al instante.

const SLIDES = ['Portada', 'Hotel', 'Itinerario', 'Precio'] as const;
const STEP_MS = 3200;

const POINTS = [
  'Pantalla completa, paso a paso, en tu compu, tablet o en videollamada.',
  'El hotel con sus fotos, el día por día y lo que incluye, antes del precio.',
  'El mismo diseño llega al link de tu cliente, con «Quiero apartar».',
  'Tú decides si ve solo el total, el precio de cada servicio o ambos.',
];

function Slide({ index }: { index: number }) {
  if (index === 0)
    return (
      <div className="flex h-full flex-col justify-end bg-gradient-to-br from-indigo-600 via-sky-500 to-cyan-400 p-6 sm:p-8">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur">
          <MapPin className="h-3.5 w-3.5" /> Tu próximo viaje
        </span>
        <p className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">Cancún</p>
        <p className="mt-1 text-sm text-white/80">12 – 17 de marzo · 2 adultos</p>
      </div>
    );
  if (index === 1)
    return (
      <div className="grid h-full grid-cols-5 gap-4 bg-slate-950 p-5 sm:p-6">
        <div className="col-span-3 rounded-2xl bg-gradient-to-br from-teal-400 via-sky-500 to-indigo-600 shadow-2xl shadow-black/40" />
        <div className="col-span-2 flex flex-col justify-center">
          <BedDouble className="h-5 w-5 text-sky-300" />
          <p className="mt-2 text-lg font-bold leading-tight sm:text-xl">Resort Playa Azul</p>
          <span className="mt-1 flex gap-0.5 text-amber-300">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className="h-3.5 w-3.5 fill-current" />
            ))}
          </span>
          <p className="mt-2 text-xs text-white/60">Todo incluido · Vista al mar · 5 noches</p>
        </div>
      </div>
    );
  if (index === 2)
    return (
      <div className="flex h-full flex-col justify-center gap-2.5 bg-slate-950 p-5 sm:p-7">
        {[
          ['Día 1', 'Llegada y bienvenida en la playa'],
          ['Día 2', 'Tour a Isla Mujeres en catamarán'],
          ['Día 3', 'Cenotes y Chichén Itzá'],
        ].map(([day, text], i) => (
          <motion.div
            key={day}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15 + i * 0.12 }}
            className="flex items-center gap-3 rounded-xl bg-white/5 p-2.5 ring-1 ring-white/10"
          >
            <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-sky-400 text-xs font-black">{day}</span>
            <span className="text-sm text-white/85">{text}</span>
          </motion.div>
        ))}
      </div>
    );
  return (
    <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-950 to-slate-950 p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-sky-300">Tu inversión</p>
      <p className="mt-2 text-4xl font-black tabular-nums sm:text-5xl">$38,900</p>
      <p className="mt-1 text-xs text-white/60">Por persona: $19,450 · Plan quincenal</p>
      <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold shadow-lg shadow-emerald-500/30">
        <Check className="h-4 w-4" /> Quiero apartar
      </span>
    </div>
  );
}

export function PresentationSection() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: '-120px' });
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  // Avanza sola solo mientras se ve (y no si la persona pidio menos movimiento)
  useEffect(() => {
    if (!inView || reduce) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), STEP_MS);
    return () => clearInterval(t);
  }, [inView, reduce]);

  return (
    <section id="presentaciones" className="relative overflow-hidden bg-gray-50 py-24 dark:bg-gray-900/40">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6 }}>
          <span className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
            <MonitorPlay className="h-4 w-4" /> Presentaciones
          </span>
          <h2 className="mt-3 text-3xl font-extrabold text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
            Cotiza como{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-sky-500 bg-clip-text text-transparent">agencia de lujo</span>
          </h2>
          <p className="mt-4 text-lg text-gray-600 dark:text-gray-400">
            Deja el PDF para después: enséñale a tu cliente su viaje como una experiencia, y el precio llega cuando ya se enamoró del destino.
          </p>
          <ul className="mt-6 space-y-3">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-3 text-gray-700 dark:text-gray-300">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                  <Check className="h-3.5 w-3.5" />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </motion.div>

        <motion.div
          ref={ref}
          initial={{ opacity: 0, y: 30, rotateX: 8 }}
          whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7 }}
          style={{ transformPerspective: 1200 }}
        >
          {/* Pantalla */}
          <div className="overflow-hidden rounded-2xl bg-slate-950 shadow-2xl shadow-indigo-900/30 ring-1 ring-black/10 dark:ring-white/10">
            <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="ml-3 flex items-center gap-1.5 text-[11px] text-white/50">
                <Plane className="h-3 w-3" /> Presentación · Cancún
              </span>
            </div>
            <div className="relative aspect-[16/10] text-white">
              <AnimatePresence mode="wait">
                <motion.div
                  key={index}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0"
                >
                  <Slide index={index} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
          {/* Pasos */}
          <div className="mt-4 flex justify-center gap-2" role="tablist" aria-label="Pasos de la presentación">
            {SLIDES.map((label, i) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                  i === index
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:text-gray-900 dark:bg-gray-800 dark:text-gray-300 dark:ring-white/10'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
