'use client';

import { useRef } from 'react';
import { motion } from 'framer-motion';
import { UserPlus, MapPin, Rocket, Plane } from 'lucide-react';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { gsap, MOTION_OK, useScrollAnimation } from '@/lib/gsap-scroll';

if (typeof window !== 'undefined') gsap.registerPlugin(MotionPathPlugin, DrawSVGPlugin);

const steps = [
  {
    number: '01',
    icon: UserPlus,
    title: 'Registra tu Agencia',
    description: 'Crea tu cuenta en menos de 2 minutos. Sin tarjeta de crédito, sin compromisos. Configura el nombre, logo y datos de tu agencia.',
    color: 'from-blue-500 to-cyan-500',
  },
  {
    number: '02',
    icon: MapPin,
    title: 'Configura Destinos',
    description: 'Agrega tus destinos, temporadas y precios. Organiza todo por temporadas como Semana Santa, Verano o Día de las Madres.',
    color: 'from-emerald-500 to-green-500',
  },
  {
    number: '03',
    icon: Rocket,
    title: 'Empieza a Vender',
    description: 'Crea cotizaciones, conviértelas a ventas, gestiona pagos y genera recibos PDF profesionales para tus clientes.',
    color: 'from-purple-500 to-pink-500',
  },
];

// Ruta entre los 3 pasos (computadora): dos "vuelos" en arco, de tarjeta a tarjeta
const ROUTE = 'M184 150 C 290 10, 494 10, 600 150 C 706 10, 910 10, 1016 150';
const STOPS = [184, 600, 1016];

/** Paso encendido (el avion ya paso por aqui). */
const ON = { opacity: 1, scale: 1, duration: 0.12, ease: 'power2.out' };
const OFF = { opacity: 0.35, scale: 0.94 };

export function HowItWorksSection() {
  const scope = useRef<HTMLDivElement>(null);

  // Al hacer scroll: la ruta se dibuja, el avion la recorre y enciende cada paso.
  // Va ligado al scroll (si regresas, regresa). Con "reducir movimiento" todo se ve quieto.
  useScrollAnimation(scope, (mm, el) => {
    mm.add({ desktop: '(min-width: 768px)', ok: MOTION_OK }, (ctx) => {
      const { desktop, ok } = ctx.conditions as { desktop: boolean; ok: boolean };
      if (!ok) return;
      const cards = gsap.utils.toArray<HTMLElement>('[data-step]', el);
      gsap.set(cards, OFF);

      if (desktop) {
        gsap.set('[data-plane]', { opacity: 0 });
        gsap
          .timeline({ scrollTrigger: { trigger: el, start: 'top 75%', end: 'bottom 60%', scrub: 0.8 }, defaults: { ease: 'none' } })
          .to(cards[0], ON, 0)
          .to('[data-plane]', { opacity: 1, duration: 0.05 }, 0.05)
          .fromTo('[data-route]', { drawSVG: '0%' }, { drawSVG: '100%', duration: 1 }, 0.1)
          .to('[data-plane]', { motionPath: { path: '[data-route]', align: '[data-route]', alignOrigin: [0.5, 0.5], autoRotate: 45 }, duration: 1 }, 0.1)
          .to(cards[1], ON, 0.58)
          .to(cards[2], ON, 1.08);
        return;
      }

      // Celular: linea vertical que se llena y el avion baja por ella
      const list = el.querySelector<HTMLElement>('[data-steps]');
      if (!list) return;
      const tl = gsap.timeline({
        scrollTrigger: { trigger: list, start: 'top 70%', end: 'bottom 65%', scrub: 0.8, invalidateOnRefresh: true },
        defaults: { ease: 'none' },
      });
      tl.fromTo('[data-line-fill]', { scaleY: 0 }, { scaleY: 1, duration: 1 }, 0).fromTo(
        '[data-plane-m]',
        { y: 0 },
        { y: () => Math.max(0, list.offsetHeight - 28), duration: 1 },
        0,
      );
      cards.forEach((card) => tl.to(card, ON, Math.min(0.95, card.offsetTop / Math.max(1, list.offsetHeight))));
    });
  });

  return (
    <section id="como-funciona" className="py-24 bg-gray-50 dark:bg-gray-900 overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-100px' }}
          transition={{ duration: 0.6 }}
          className="text-center mb-12 md:mb-4"
        >
          <span className="text-sm font-semibold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider">Cómo Funciona</span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white">
            Empieza en <span className="bg-gradient-to-r from-blue-600 to-cyan-600 bg-clip-text text-transparent">3 simples pasos</span>
          </h2>
        </motion.div>

        <div ref={scope} className="relative">
          {/* Computadora: ruta de vuelo sobre las tarjetas */}
          <div aria-hidden className="relative mb-2 hidden md:block">
            <svg viewBox="0 0 1200 170" className="h-auto w-full overflow-visible">
              <defs>
                <linearGradient id="hiw-route" x1="0" x2="1">
                  <stop offset="0%" stopColor="#3b82f6" />
                  <stop offset="50%" stopColor="#10b981" />
                  <stop offset="100%" stopColor="#d946ef" />
                </linearGradient>
              </defs>
              <path d={ROUTE} fill="none" strokeWidth="2" strokeDasharray="6 10" className="stroke-gray-300 dark:stroke-gray-700" />
              <path data-route d={ROUTE} fill="none" stroke="url(#hiw-route)" strokeWidth="3" strokeLinecap="round" />
              {STOPS.map((x) => (
                <circle key={x} cx={x} cy={150} r="7" className="fill-white stroke-cyan-500 dark:fill-gray-900" strokeWidth="3" />
              ))}
            </svg>
            <span
              data-plane
              className="absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-full bg-white text-cyan-600 shadow-lg ring-1 ring-cyan-100 motion-reduce:hidden dark:bg-gray-800 dark:ring-gray-700"
            >
              <Plane className="h-5 w-5" />
            </span>
          </div>

          <div data-steps className="relative grid grid-cols-1 gap-8 md:grid-cols-3 lg:gap-12">
            {/* Celular: linea vertical con el avion */}
            <div aria-hidden className="absolute bottom-0 left-6 top-0 w-0.5 -translate-x-1/2 md:hidden">
              <div className="absolute inset-0 border-l-2 border-dashed border-gray-300 dark:border-gray-700" />
              <div data-line-fill className="absolute inset-0 origin-top bg-gradient-to-b from-blue-500 via-emerald-500 to-fuchsia-500" />
              <span
                data-plane-m
                className="absolute -left-[13px] top-0 flex h-7 w-7 items-center justify-center rounded-full bg-white text-cyan-600 shadow-md ring-1 ring-cyan-100 motion-reduce:hidden dark:bg-gray-800 dark:ring-gray-700"
              >
                <Plane className="h-4 w-4 rotate-[135deg]" />
              </span>
            </div>

            {steps.map((step) => (
              <div key={step.number} data-step className="relative ml-12 md:ml-0">
                <div className="relative h-full rounded-2xl border border-gray-100 bg-white p-6 text-left shadow-lg transition-shadow duration-300 hover:shadow-xl sm:p-8 md:text-center dark:border-gray-700 dark:bg-gray-800">
                  <div className="mb-5 flex items-center gap-4 md:mb-0 md:block">
                    {/* Number badge */}
                    <div
                      className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${step.color} text-lg font-bold text-white shadow-lg md:mb-6`}
                    >
                      {step.number}
                    </div>
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br md:mx-auto md:mb-5 md:h-16 md:w-16 ${step.color}`}
                    >
                      <step.icon className="h-6 w-6 text-white md:h-8 md:w-8" />
                    </div>
                  </div>

                  <h3 className="mb-3 text-xl font-bold text-gray-900 dark:text-white">{step.title}</h3>
                  <p className="leading-relaxed text-gray-600 dark:text-gray-400">{step.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
