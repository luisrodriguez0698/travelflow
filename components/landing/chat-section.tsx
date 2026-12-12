'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { AlarmClock, ArrowUpRight, CheckCheck, Forward, Hash, Headset, ImageIcon, MessageCircle, Mic, Play, SmilePlus, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

// Celular con una conversacion del equipo que se va escribiendo sola (se repite).

type Step =
  | { kind: 'sale'; who: string; text: string }
  | { kind: 'typing'; who: string }
  | { kind: 'voice'; who: string }
  | { kind: 'mine-reply'; quote: string; text: string }
  | { kind: 'mine-photo' }
  | { kind: 'forward'; who: string; text: string };

const SCRIPT: { step: Step; wait: number }[] = [
  { step: { kind: 'sale', who: 'Luis', text: '¡Cerré la venta a Cancún! 🎉' }, wait: 1600 },
  { step: { kind: 'typing', who: 'Sofía' }, wait: 1300 },
  { step: { kind: 'voice', who: 'Sofía' }, wait: 2200 },
  { step: { kind: 'mine-reply', quote: '🎤 Nota de voz', text: '¡Perfecto! Le mando su comprobante 👇' }, wait: 1500 },
  { step: { kind: 'mine-photo' }, wait: 2600 },
  { step: { kind: 'forward', who: 'Marco', text: 'Tarifas de verano suben 8% el día 1.º ✈️' }, wait: 3800 },
];

const TONES: Record<string, string> = { Luis: 'text-emerald-600', Sofía: 'text-fuchsia-600', Marco: 'text-amber-600' };
const AVATAR: Record<string, string> = { Luis: 'from-emerald-400 to-teal-500', Sofía: 'from-fuchsia-400 to-pink-500', Marco: 'from-amber-400 to-orange-500' };

function Avatar({ who }: { who: string }) {
  return <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[10px] font-bold text-white', AVATAR[who])}>{who[0]}</span>;
}

const mineBubble = 'bg-gradient-to-br from-blue-600 via-blue-700 to-blue-800 text-white shadow-[0_4px_14px_-6px_rgba(37,99,235,0.6)]';
const otherBubble = 'bg-white text-slate-800 shadow-[0_2px_8px_-4px_rgba(15,23,42,0.18)]';

function Time({ light, ticks }: { light?: boolean; ticks?: 'sent' | 'seen' }) {
  return (
    <span className={cn('ml-2 inline-flex translate-y-0.5 items-center gap-0.5 text-[9px]', light ? 'text-white/70' : 'text-slate-400')}>
      10:24
      {ticks && <CheckCheck className={cn('h-3 w-3 transition-colors duration-700', ticks === 'seen' ? 'text-sky-300' : 'text-white/60')} />}
    </span>
  );
}

/** Ondas de la nota de voz: se mueven mientras "suena" */
function Wave({ playing }: { playing: boolean }) {
  const bars = [5, 9, 14, 8, 12, 16, 10, 6, 13, 9, 15, 7, 11, 5, 9, 13, 6];
  return (
    <span className="flex h-5 flex-1 items-center gap-[2px]">
      {bars.map((h, i) => (
        <motion.span
          key={i}
          className="w-[3px] rounded-full bg-fuchsia-400"
          initial={{ height: h }}
          animate={playing ? { height: [h, Math.max(4, 18 - h), h] } : { height: h }}
          transition={playing ? { duration: 0.9, repeat: Infinity, delay: i * 0.05 } : undefined}
        />
      ))}
    </span>
  );
}

function Bubble({ step, seen }: { step: Step; seen: boolean }) {
  if (step.kind === 'typing') {
    return (
      <div className="flex items-end gap-1.5">
        <Avatar who={step.who} />
        <div className={cn('rounded-2xl rounded-bl-sm px-3 py-2.5', otherBubble)}>
          <span className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-slate-400" animate={{ y: [0, -3, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
            ))}
          </span>
        </div>
      </div>
    );
  }
  if (step.kind === 'sale') {
    return (
      <div className="flex items-end gap-1.5">
        <Avatar who={step.who} />
        <div className="relative max-w-[82%]">
          <div className={cn('rounded-2xl rounded-tl-sm px-2.5 py-1.5 text-[11px]', otherBubble)}>
            <span className={cn('block text-[10px] font-semibold', TONES[step.who])}>{step.who}</span>
            {step.text}
            <span className="mt-1.5 flex items-center gap-2 rounded-xl border border-sky-100 bg-sky-50 px-2 py-1.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-cyan-400 text-white">
                <Hash className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[10px] font-bold">Mariana López · AUR-1001</span>
                <span className="text-[9px] text-slate-500">Venta · $38,500</span>
              </span>
              <ArrowUpRight className="h-3 w-3 text-sky-500" />
            </span>
            <Time />
          </div>
          <motion.span
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.9, type: 'spring', stiffness: 500, damping: 15 }}
            className="absolute -bottom-2.5 left-2 rounded-full border border-white bg-white px-1.5 py-0.5 text-[10px] shadow"
          >
            🎉 2
          </motion.span>
        </div>
      </div>
    );
  }
  if (step.kind === 'voice') {
    return (
      <div className="flex items-end gap-1.5">
        <Avatar who={step.who} />
        <div className={cn('w-[78%] rounded-2xl rounded-tl-sm px-2.5 py-1.5', otherBubble)}>
          <span className={cn('block text-[10px] font-semibold', TONES[step.who])}>{step.who}</span>
          <span className="flex items-center gap-2 py-1">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow">
              <Play className="ml-0.5 h-3 w-3 fill-current" />
            </span>
            <Wave playing />
            <span className="rounded-full bg-slate-100 px-1 text-[9px] font-bold">1.5×</span>
          </span>
          <span className="flex items-center justify-between text-[9px] text-slate-400">
            <span className="flex items-center gap-1">
              0:12 <Mic className="h-2.5 w-2.5" />
            </span>
            10:24
          </span>
        </div>
      </div>
    );
  }
  if (step.kind === 'mine-reply') {
    return (
      <div className="flex justify-end">
        <div className={cn('max-w-[82%] rounded-2xl rounded-tr-sm px-2.5 py-1.5 text-[11px]', mineBubble)}>
          <span className="mb-1 block rounded-lg border-l-[3px] border-sky-300 bg-black/20 px-2 py-1 text-[10px]">
            <span className="block font-semibold text-sky-200">Sofía</span>
            {step.quote}
          </span>
          {step.text}
          <Time light ticks="seen" />
        </div>
      </div>
    );
  }
  if (step.kind === 'mine-photo') {
    return (
      <div className="flex justify-end">
        <div className={cn('w-[70%] rounded-2xl p-1', mineBubble)}>
          <span className="relative block overflow-hidden rounded-xl bg-gradient-to-br from-emerald-400 via-teal-400 to-cyan-500 p-3 text-white">
            <span className="block text-[9px] uppercase tracking-wider text-white/80">Comprobante de pago</span>
            <span className="block text-lg font-black">$5,000</span>
            <span className="block text-[9px] text-white/90">Abono 2 de 4 · Cancún</span>
            <span className="absolute -right-3 -top-3 h-12 w-12 rounded-full bg-white/20" />
            <span className="absolute bottom-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/30">
              <ImageIcon className="h-3 w-3" />
            </span>
          </span>
          <span className="flex justify-end px-1.5 pb-0.5">
            <Time light ticks={seen ? 'seen' : 'sent'} />
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-end gap-1.5">
      <Avatar who={step.who} />
      <div className={cn('max-w-[82%] rounded-2xl rounded-tl-sm px-2.5 py-1.5 text-[11px]', otherBubble)}>
        <span className={cn('block text-[10px] font-semibold', TONES[step.who])}>{step.who}</span>
        <span className="flex items-center gap-1 text-[9px] italic text-slate-400">
          <Forward className="h-2.5 w-2.5" /> Reenviado
        </span>
        {step.text}
        <Time />
      </div>
    </div>
  );
}

function ChatPhone({ play }: { play: boolean }) {
  const [shown, setShown] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!play) return;
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      i += 1;
      if (i > SCRIPT.length) {
        // Vuelve a empezar
        i = 0;
        setSeen(false);
        setShown(0);
        setRound((r) => r + 1);
        timer = setTimeout(next, 700);
        return;
      }
      setShown(i);
      if (SCRIPT[i - 1].step.kind === 'mine-photo') setTimeout(() => setSeen(true), 1400);
      timer = setTimeout(next, SCRIPT[i - 1].wait);
    };
    timer = setTimeout(next, 500);
    return () => clearTimeout(timer);
  }, [play]);

  // "Escribiendo…" desaparece cuando llega su mensaje
  const visible = SCRIPT.slice(0, shown).filter((s, idx) => s.step.kind !== 'typing' || idx === shown - 1);

  return (
    <div className="relative mx-auto w-[280px] rounded-[2.8rem] bg-gray-900 p-3 shadow-2xl shadow-blue-900/30 ring-1 ring-white/10">
      <div className="absolute left-1/2 top-4 z-20 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
      <div className="relative flex h-[560px] flex-col overflow-hidden rounded-[2.2rem] bg-slate-100">
        {/* Encabezado */}
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white/95 px-3 pb-2 pt-11 backdrop-blur">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-white">
            <Users className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-slate-900">Toda la agencia</span>
            <span className="block text-[10px] text-emerald-600">Sofía, Luis y Marco en línea</span>
          </span>
        </div>
        {/* Conversacion */}
        <div
          className="flex flex-1 flex-col justify-end gap-2.5 overflow-hidden px-2.5 py-3"
          style={{ backgroundImage: 'radial-gradient(rgba(15,23,42,0.06) 1px, transparent 1px)', backgroundSize: '14px 14px' }}
        >
          <div className="mx-auto mb-1 rounded-lg bg-white px-2.5 py-0.5 text-[9px] font-semibold text-slate-600 shadow-sm">Hoy</div>
          <AnimatePresence initial={false} mode="popLayout">
            {visible.map((s, idx) => (
              <motion.div
                key={`${round}-${SCRIPT.indexOf(s)}`}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15 } }}
                transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                className={cn(idx === 0 && s.step.kind === 'sale' && 'pb-1.5', s.step.kind === 'sale' && 'pb-2')}
              >
                <Bubble step={s.step} seen={seen} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
        {/* Caja de escribir */}
        <div className="flex items-center gap-1.5 border-t border-slate-200 bg-white px-2 py-2">
          <span className="flex-1 rounded-full bg-slate-100 px-3 py-2 text-[10px] text-slate-400">Mensaje (@ persona, # venta)</span>
          <motion.span
            animate={{ scale: [1, 1.08, 1] }}
            transition={{ duration: 1.6, repeat: Infinity }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-md shadow-blue-600/40"
          >
            <Mic className="h-3.5 w-3.5" />
          </motion.span>
        </div>
      </div>
    </div>
  );
}

const POINTS = [
  { icon: Hash, title: 'Ventas vinculadas', text: 'Escribe # y comparte una venta, cliente o cotización; se abre con un toque.', color: 'from-sky-500 to-cyan-400' },
  { icon: Mic, title: 'Notas de voz', text: 'Graba en un toque y escucha a 1.5× o 2× mientras sigues trabajando.', color: 'from-fuchsia-500 to-pink-400' },
  { icon: CheckCheck, title: 'Visto por', text: 'Palomitas azules y quién ya leyó tu mensaje en el grupo.', color: 'from-blue-600 to-indigo-400' },
  { icon: SmilePlus, title: 'Reacciones y respuestas', text: 'Desliza para responder, reacciona y reenvía a otro chat.', color: 'from-amber-500 to-orange-400' },
  { icon: ImageIcon, title: 'Fotos y archivos', text: 'Pega una captura, revisa la vista previa y descárgala cuando quieras.', color: 'from-emerald-500 to-teal-400' },
  { icon: AlarmClock, title: 'Recordatorios', text: 'Convierte cualquier mensaje en un pendiente con fecha y hora.', color: 'from-violet-500 to-purple-400' },
];

export function ChatSection() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.3 });

  return (
    <section id="chat" className="relative overflow-hidden bg-gradient-to-b from-white via-sky-50/60 to-white py-24 dark:from-gray-950 dark:via-slate-900 dark:to-gray-950">
      <div aria-hidden className="absolute -left-24 top-20 h-80 w-80 rounded-full bg-blue-400/20 blur-3xl" />
      <div aria-hidden className="absolute -right-24 bottom-10 h-96 w-96 rounded-full bg-fuchsia-400/15 blur-3xl" />
      <div ref={ref} className="relative mx-auto grid max-w-7xl items-center gap-16 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <motion.div
          className="order-2 lg:order-1"
          initial={{ opacity: 0, y: 40, rotate: -4 }}
          whileInView={{ opacity: 1, y: 0, rotate: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="relative">
            <ChatPhone play={inView} />
            {/* Tarjetitas flotantes */}
            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -left-2 top-24 hidden items-center gap-2 rounded-2xl border border-white/60 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-700 shadow-xl backdrop-blur-md sm:flex lg:-left-6"
            >
              <CheckCheck className="h-4 w-4 text-sky-500" /> Visto por 3
            </motion.div>
            <motion.div
              animate={{ y: [0, 8, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
              className="absolute -right-2 bottom-28 hidden items-center gap-2 rounded-2xl border border-white/60 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-700 shadow-xl backdrop-blur-md sm:flex lg:-right-4"
            >
              <Headset className="h-4 w-4 text-violet-500" /> Soporte NIIX aquí mismo
            </motion.div>
          </div>
        </motion.div>

        <div className="order-1 lg:order-2">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-500 text-white shadow-lg shadow-blue-500/30">
              <MessageCircle className="h-6 w-6" />
            </span>
            <span className="text-sm font-semibold uppercase tracking-widest text-blue-600 dark:text-sky-400">Chat del equipo</span>
            <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">Nuevo</span>
          </div>
          <h2 className="mt-5 text-3xl font-extrabold leading-tight text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
            Tu equipo conectado,{' '}
            <span className="bg-gradient-to-r from-blue-600 via-indigo-500 to-fuchsia-500 bg-clip-text text-transparent">como en WhatsApp</span>
          </h2>
          <p className="mt-4 text-lg text-gray-600 dark:text-gray-400">
            Platiquen dentro del sistema, junto a sus ventas y cobros. Nada se pierde en el celular personal de nadie, y cuando alguien se va, la información se queda en tu agencia.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {POINTS.map((p, i) => {
              const Icon = p.icon;
              return (
                <motion.div
                  key={p.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08 }}
                  whileHover={{ y: -4 }}
                  className="group flex gap-3 rounded-2xl border border-gray-200/80 bg-white/70 p-4 shadow-sm backdrop-blur transition-shadow hover:shadow-lg dark:border-white/10 dark:bg-white/5"
                >
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform group-hover:-rotate-6', p.color)}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span className="block font-semibold text-gray-900 dark:text-white">{p.title}</span>
                    <span className="mt-0.5 block text-sm leading-snug text-gray-600 dark:text-gray-400">{p.text}</span>
                  </span>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
