'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { CalendarClock, PlaneTakeoff, AlertCircle, Sparkles } from 'lucide-react';
import { PILO_TRICK_MS, PILO_TRICKS, PlaneMascot, type PiloTrick } from '@/components/plane-mascot';
import { SeasonalBackdropToggle, useSeason } from '@/components/seasonal';
import { anniversaryYears, type SeasonId } from '@/lib/seasonal';
import { seasonShort, seasonYear } from '@/lib/seasonal-messages';

// La postal (y html-to-image) solo se descarga cuando alguien la abre
const SeasonCardDialog = dynamic(() => import('./season-card').then((m) => m.SeasonCardDialog), { ssr: false });

// Frases sin genero gramatical (no sabemos el genero de cada persona y
// adivinarlo por el nombre puede equivocarse). Cambian cada dia.
const PHRASES = [
  '¿Preparamos nuevas ventas hoy?',
  'Hoy es un gran día para cerrar ventas ✈️',
  'Tus clientes están por despegar. ¡Vamos!',
  'Cada gran viaje empieza con una buena cotización.',
  'Un paso más cerca de tu meta del mes.',
  'Que hoy despeguen muchas reservaciones 🛫',
];

function greetingFor(hour: number) {
  if (hour >= 5 && hour < 12) return { text: 'Buenos días', emoji: '☀️' };
  if (hour >= 12 && hour < 19) return { text: 'Buenas tardes', emoji: '🌤️' };
  return { text: 'Buenas noches', emoji: '🌙' };
}

export function DashboardGreeting({
  firstName,
  paymentsDueToday,
  departuresToday,
  overdueCount,
  agencyId,
  agencyName,
  agencyLogo,
  agencyAnniversary,
}: {
  firstName: string | null;
  paymentsDueToday: number;
  departuresToday: number;
  overdueCount: number;
  agencyId: string;
  agencyName: string;
  agencyLogo: string | null;
  /** Aniversario de la agencia (YYYY-MM-DD) si lo guardo en Configuracion. */
  agencyAnniversary: string | null;
}) {
  // La hora del dispositivo (no la del servidor), calculada al montar
  const [now, setNow] = useState<Date | null>(null);
  const [mood, setMood] = useState<'wave' | 'idle'>('wave');
  useEffect(() => {
    setNow(new Date());
    const t = setTimeout(() => setMood('idle'), 3500); // saluda al entrar y luego flota
    return () => clearTimeout(t);
  }, []);

  // Trucos de Pilo: guiña al entrar (una vez por sesion), de vez en cuando hace uno solo y al tocarlo otro
  const [trick, setTrick] = useState<{ name: PiloTrick; key: number } | null>(null);
  const trickBusy = useRef(false);
  const lastTrick = useRef<PiloTrick | null>(null);
  const playTrick = useCallback((name?: PiloTrick) => {
    if (trickBusy.current) return;
    const options = PILO_TRICKS.filter((t) => t !== lastTrick.current);
    const pick = name ?? options[Math.floor(Math.random() * options.length)];
    lastTrick.current = pick;
    trickBusy.current = true;
    setTrick({ name: pick, key: Date.now() });
    setTimeout(() => {
      trickBusy.current = false;
      setTrick(null);
    }, PILO_TRICK_MS[pick] + 150);
  }, []);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    try {
      if (sessionStorage.getItem('niix:pilo-hello') !== '1') {
        sessionStorage.setItem('niix:pilo-hello', '1');
        timers.push(setTimeout(() => playTrick('wink'), 3900)); // despues de saludar con el ala
      }
    } catch {
      /* sin sessionStorage */
    }
    // Cada ~minuto, si la pestaña esta a la vista, Pilo hace algo (sin molestar)
    const every = setInterval(() => {
      if (document.visibilityState === 'visible' && Math.random() < 0.6) playTrick();
    }, 55_000);
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(every);
    };
  }, [playTrick]);

  const greet = now ? greetingFor(now.getHours()) : null;
  const dayIndex = now ? Math.floor(now.getTime() / 86_400_000) : 0;

  // Temporada: Pilo trae un mensaje para la agencia (con su nombre) y una postal para compartir.
  // El aniversario de la agencia (su propia fecha) gana sobre la temporada esos dias.
  const season = useSeason();
  const years = now ? anniversaryYears(agencyAnniversary, now) : null;
  const card: { id: SeasonId; year: number; years: number } | null = !now
    ? null
    : years
      ? { id: 'aniversario', year: seasonYear('aniversario', now), years }
      : season
        ? { id: season.id, year: seasonYear(season.id, now), years: season.id === 'aniversario' ? 1 : 0 }
        : null;
  const cardKey = card ? `niix:season-card:${card.id}:${card.year}` : '';
  const [cardOpen, setCardOpen] = useState(false);
  const [cardSeen, setCardSeen] = useState(true);
  useEffect(() => {
    if (!cardKey) return;
    try {
      setCardSeen(localStorage.getItem(cardKey) === '1');
    } catch {
      setCardSeen(false);
    }
  }, [cardKey]);
  // La primera vez el sobre espera a que lo abran; despues se abre solito
  const [firstOpen, setFirstOpen] = useState(false);
  const openCard = () => {
    setFirstOpen(!cardSeen);
    setCardOpen(true);
    setCardSeen(true);
    try {
      localStorage.setItem(cardKey, '1');
    } catch {
      /* modo privado */
    }
  };

  const phrase = card ? seasonShort(card.id, agencyName, card.years) : PHRASES[dayIndex % PHRASES.length];
  const allClear = paymentsDueToday === 0 && departuresToday === 0 && overdueCount === 0;

  const chips = [
    paymentsDueToday > 0 && {
      href: '/sales',
      icon: CalendarClock,
      label: `${paymentsDueToday} pago${paymentsDueToday !== 1 ? 's' : ''} vence${paymentsDueToday !== 1 ? 'n' : ''} hoy`,
      className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
    },
    departuresToday > 0 && {
      href: '/calendar',
      icon: PlaneTakeoff,
      label: `${departuresToday} viaje${departuresToday !== 1 ? 's' : ''} sale${departuresToday !== 1 ? 'n' : ''} hoy`,
      className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
    },
    overdueCount > 0 && {
      href: '/sales',
      icon: AlertCircle,
      label: `${overdueCount} pago${overdueCount !== 1 ? 's' : ''} vencido${overdueCount !== 1 ? 's' : ''}`,
      className: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    },
  ].filter(Boolean) as { href: string; icon: typeof CalendarClock; label: string; className: string }[];

  // Pilo: mas chico en celular (el saludo no se amontona)
  const mascotClass = 'h-[38px] w-[52px] sm:h-[55px] sm:w-[76px]';

  return (
    <div>
      <div className="flex items-center gap-3 sm:gap-4">
        <motion.div
          initial={{ x: -40, opacity: 0, rotate: -10 }}
          animate={{ x: 0, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 160, damping: 14 }}
          className="shrink-0"
        >
          {card ? (
            <button
              type="button"
              // Si aun no abre su mensaje, Pilo se lo entrega; si ya lo vio, hace un truco
              onClick={() => (cardSeen ? playTrick() : openCard())}
              className="relative block rounded-2xl transition-transform hover:scale-105 active:scale-95"
              aria-label={cardSeen ? 'Pilo' : 'Ver el mensaje de Pilo'}
            >
              <PlaneMascot
                size={64}
                mood={cardSeen ? mood : 'wave'}
                className={mascotClass}
                trick={trick?.name ?? null}
                trickKey={trick?.key ?? 0}
                costume={card.id === 'aniversario' ? 'aniversario' : null}
              />
              {!cardSeen && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[11px] shadow-md ring-2 ring-background animate-bounce">
                  💌
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => playTrick()}
              className="block rounded-2xl transition-transform hover:scale-105 active:scale-95"
              aria-label="Pilo"
            >
              <PlaneMascot size={64} mood={mood} className={mascotClass} trick={trick?.name ?? null} trickKey={trick?.key ?? 0} />
            </button>
          )}
        </motion.div>

        <div className="min-w-0">
          <motion.h1
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-xl sm:text-3xl font-bold text-foreground leading-tight"
          >
            {greet ? (
              <>
                {greet.text}
                {firstName ? `, ${firstName}` : ''} <span aria-hidden>{greet.emoji}</span>
              </>
            ) : (
              <>¡Hola{firstName ? `, ${firstName}` : ''}!</>
            )}
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-sm sm:text-base leading-snug text-muted-foreground mt-0.5"
          >
            {phrase}
          </motion.p>
        </div>
      </div>

      {/* Avisos: en celular una fila deslizable a lo ancho; en computadora alineados con el texto */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        className="-mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pl-[92px] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:whitespace-nowrap"
      >
        {card && (
          <button
            type="button"
            onClick={openCard}
            className={`inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 via-fuchsia-500 to-indigo-500 px-3 py-1 text-xs font-semibold text-white shadow-sm shadow-fuchsia-500/30 transition-transform hover:scale-[1.03] active:scale-95 ${cardSeen ? '' : 'animate-pulse'}`}
          >
            {card.id === 'aniversario'
              ? `🎉 ${cardSeen ? 'Ver tu postal de aniversario' : '¡Pilo te trae algo por tu aniversario!'}`
              : `💌 ${cardSeen ? 'Ver tu postal de temporada' : 'Pilo tiene un mensaje para ti'}`}
          </button>
        )}
        {allClear ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 px-3 py-1 text-xs font-medium">
            <Sparkles className="w-3.5 h-3.5" /> Todo al día por hoy
          </span>
        ) : (
          chips.map((c) => (
            <Link
              key={c.label}
              href={c.href}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-transform hover:scale-[1.03] active:scale-95 ${c.className}`}
            >
              <c.icon className="w-3.5 h-3.5" /> {c.label}
            </Link>
          ))
        )}
        {/* Pausar o volver a poner la nieve/corazones del fondo */}
        <SeasonalBackdropToggle />
      </motion.div>

      {card && cardOpen && (
        <SeasonCardDialog
          open={cardOpen}
          onOpenChange={setCardOpen}
          season={card.id}
          year={card.year}
          years={card.years}
          agencyId={agencyId}
          agencyName={agencyName}
          agencyLogo={agencyLogo}
          waitForTap={firstOpen}
        />
      )}
    </div>
  );
}
