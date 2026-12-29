'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from 'framer-motion';
import {
  BedDouble,
  Bus,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Maximize2,
  MessageCircle,
  Minimize2,
  Moon,
  Plane,
  Sparkles,
  Star,
  Tag,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import type { QuoteData } from '@/lib/client-portal';
import { AnimatedNumber } from '@/components/animated-number';
import { dayDate, dayRanges, rangeLabel, rangeNumber, type DayRange, type ItineraryDay } from '@/lib/itinerary';
import { cn } from '@/lib/utils';
import { eventsForRange } from '@/lib/service-agenda';
import { ServiceAgendaList } from '@/components/itinerary/service-agenda-list';

// Presentacion de la cotizacion a pantalla completa (tipo Canva/PowerPoint): primero
// enamora (destino, hoteles con fotos, itinerario) y al final muestra el precio y
// como pagarlo. La usa el agente frente al cliente y el cliente desde su link.
// Solo recibe datos que el cliente ya puede ver (QuoteData): nunca costos ni ganancia.

const TZ = 'America/Mexico_City';
const FREQUENCY: Record<string, string> = { QUINCENAL: 'quincenales', MENSUAL: 'mensuales', PERSONALIZADO: '' };
const DAYS_PER_SLIDE = 3;

const money = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;
const fmt = (d: string | Date, opts: Intl.DateTimeFormatOptions) => new Date(d).toLocaleDateString('es-MX', { timeZone: TZ, ...opts });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Hotel = QuoteData['hotels'][number];
type DayEntry = { range: DayRange; day: ItineraryDay };

type Slide =
  | { kind: 'cover' }
  | { kind: 'destination' }
  | { kind: 'hotel'; hotel: Hotel }
  | { kind: 'journey' }
  | { kind: 'itinerary'; entries: DayEntry[]; page: number; pages: number }
  | { kind: 'includes' }
  | { kind: 'price' }
  | { kind: 'closing' };

function buildSlides(data: QuoteData): Slide[] {
  const slides: Slide[] = [{ kind: 'cover' }];
  if (data.destinationDescription) slides.push({ kind: 'destination' });
  for (const hotel of data.hotels) slides.push({ kind: 'hotel', hotel });
  if (data.flights.length || data.transfers.length || data.tours.length) slides.push({ kind: 'journey' });
  const days = data.itinerary?.days ?? [];
  if (days.length) {
    const ranges = dayRanges(days);
    const entries = days.map((day, i) => ({ day, range: ranges[i] }));
    const pages = Math.ceil(entries.length / DAYS_PER_SLIDE);
    for (let p = 0; p < pages; p++) slides.push({ kind: 'itinerary', entries: entries.slice(p * DAYS_PER_SLIDE, (p + 1) * DAYS_PER_SLIDE), page: p, pages });
  }
  if (data.itinerary && (data.itinerary.includes.length || data.itinerary.excludes.length)) slides.push({ kind: 'includes' });
  slides.push({ kind: 'price' }, { kind: 'closing' });
  return slides;
}

/** Fotos de la presentacion: las de los hoteles (la primera es la portada). */
function allPhotos(data: QuoteData) {
  return data.hotels.flatMap((h) => h.images);
}

export function QuotePresentation({
  data,
  onClose,
  mode,
  onAccept,
  contactHref,
  accepted = false,
}: {
  data: QuoteData;
  onClose: () => void;
  /** agent: frente al cliente; client: desde su link (con "Quiero apartar"). */
  mode: 'agent' | 'client';
  onAccept?: () => void;
  /** WhatsApp del agente ("Tengo dudas"). */
  contactHref?: string | null;
  accepted?: boolean;
}) {
  const slides = useMemo(() => buildSlides(data), [data]);
  const photos = useMemo(() => allPhotos(data), [data]);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

  const go = useCallback(
    (target: number) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, target));
      if (clamped === index) return;
      setDirection(clamped > index ? 1 : -1);
      setIndex(clamped);
    },
    [index, slides.length],
  );
  const next = useCallback(() => go(index + 1), [go, index]);
  const prev = useCallback(() => go(index - 1), [go, index]);

  // Teclado: flechas, espacio, Inicio/Fin y Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prev();
      } else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(slides.length - 1);
      else if (e.key === 'Escape' && !document.fullscreenElement) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, go, onClose, slides.length]);

  // Sin scroll de la pagina de atras mientras se presenta
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Pantalla completa (no existe en el iPhone: ahi ya ocupa toda la pantalla)
  useEffect(() => {
    setCanFullscreen(!!document.fullscreenEnabled);
    const sync = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void rootRef.current?.requestFullscreen().catch(() => {});
  };

  // Precarga las fotos de la siguiente diapositiva (sin parpadeos al avanzar)
  useEffect(() => {
    const upcoming = slides[index + 1];
    const srcs = upcoming?.kind === 'hotel' ? upcoming.hotel.images.slice(0, 3) : [];
    for (const src of srcs) {
      const img = new Image();
      img.src = src;
    }
  }, [index, slides]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (Math.abs(info.offset.x) < 60 || Math.abs(info.offset.x) < Math.abs(info.offset.y)) return;
    if (info.offset.x < 0) next();
    else prev();
  };

  const slide = slides[index];
  const last = index === slides.length - 1;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[70] overflow-hidden bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Presentación de la cotización"
    >
      {/* Fondo: la portada desenfocada da continuidad entre diapositivas sin foto */}
      {photos[0] && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photos[0]} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-3xl" />
      )}
      <div className="absolute inset-0 bg-gradient-to-br from-indigo-950/90 via-slate-950/85 to-slate-950" />

      {/* Barra de progreso tipo historias */}
      <div className="absolute inset-x-0 top-0 z-20 flex gap-1 px-3 pt-[max(0.6rem,env(safe-area-inset-top))] sm:px-6">
        {slides.map((_, i) => (
          <button key={i} type="button" onClick={() => go(i)} className="group h-4 flex-1 py-1.5" aria-label={`Ir a la diapositiva ${i + 1}`}>
            <span className="block h-1 overflow-hidden rounded-full bg-white/20">
              <motion.span
                className="block h-full rounded-full bg-white"
                initial={false}
                animate={{ width: i <= index ? '100%' : '0%' }}
                transition={{ duration: reduce ? 0 : 0.35 }}
              />
            </span>
          </button>
        ))}
      </div>

      {/* Encabezado: agencia, contador y controles */}
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-3 pt-[calc(max(0.6rem,env(safe-area-inset-top))+1.1rem)] sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          {data.agency.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={data.agency.logo}
              alt={data.agency.name}
              className="h-8 max-w-[120px] rounded-lg bg-white/90 object-contain p-1 sm:h-9 sm:max-w-[150px]"
            />
          ) : (
            <span className="truncate text-sm font-bold">{data.agency.name}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs tabular-nums text-white/60">
            {index + 1} / {slides.length}
          </span>
          {canFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20 sm:flex"
              aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            >
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20"
            aria-label="Cerrar presentación"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Diapositiva */}
      <AnimatePresence initial={false} custom={direction} mode="popLayout">
        <motion.div
          key={index}
          custom={direction}
          className="absolute inset-0 touch-pan-y"
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: direction * 80, scale: 0.98 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: direction * -80, scale: 0.98 }}
          transition={{ duration: reduce ? 0.15 : 0.5, ease: [0.22, 1, 0.36, 1] }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.12}
          onDragEnd={onDragEnd}
        >
          <SlideView
            slide={slide}
            data={data}
            mode={mode}
            accepted={accepted}
            onAccept={onAccept}
            contactHref={contactHref}
            onClose={onClose}
            cover={photos[0] ?? null}
          />
        </motion.div>
      </AnimatePresence>

      {/* Navegacion: flechas a los lados (computadora) y abajo (celular) */}
      <button
        type="button"
        onClick={prev}
        disabled={index === 0}
        className="absolute left-4 top-1/2 z-20 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20 disabled:opacity-0 lg:flex"
        aria-label="Anterior"
      >
        <ChevronLeft className="h-6 w-6" />
      </button>
      <button
        type="button"
        onClick={next}
        disabled={last}
        className="absolute right-4 top-1/2 z-20 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20 disabled:opacity-0 lg:flex"
        aria-label="Siguiente"
      >
        <ChevronRight className="h-6 w-6" />
      </button>
      <div className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-t from-slate-950 via-slate-950/85 to-transparent px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-10 lg:hidden">
        <button
          type="button"
          onClick={prev}
          disabled={index === 0}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 backdrop-blur transition disabled:opacity-30"
          aria-label="Anterior"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span className="text-[11px] text-white/50">Desliza para avanzar</span>
        <button
          type="button"
          onClick={next}
          disabled={last}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-900 shadow-lg transition disabled:opacity-30"
          aria-label="Siguiente"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

// ── Diapositivas ──

/** Contenedor comun: deja espacio para el encabezado y la navegacion; si no cabe, hace scroll. */
function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain pb-32 pt-20 lg:pb-12 lg:pt-24">
      <div className={cn('mx-auto flex min-h-full w-full max-w-6xl flex-col justify-center px-5 sm:px-10 lg:px-20', className)}>{children}</div>
    </div>
  );
}

/** Aparece con un pequeño retraso escalonado (los textos entran uno tras otro). */
function Rise({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.15 + delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.25em] text-sky-300 sm:text-sm">{children}</p>;
}

/** Foto a todo lo ancho con zoom lento (efecto Ken Burns). */
function KenBurns({ src, className }: { src: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.img
      src={src}
      alt=""
      className={cn('absolute inset-0 h-full w-full object-cover', className)}
      initial={{ scale: 1.02 }}
      animate={reduce ? undefined : { scale: 1.14 }}
      transition={{ duration: 14, ease: 'linear' }}
    />
  );
}

function SlideView({
  slide,
  data,
  mode,
  accepted,
  onAccept,
  contactHref,
  onClose,
  cover,
}: {
  slide: Slide;
  data: QuoteData;
  mode: 'agent' | 'client';
  accepted: boolean;
  onAccept?: () => void;
  contactHref?: string | null;
  onClose: () => void;
  cover: string | null;
}) {
  switch (slide.kind) {
    case 'cover':
      return <CoverSlide data={data} cover={cover} />;
    case 'destination':
      return <DestinationSlide data={data} photo={data.hotels.flatMap((h) => h.images)[1] ?? cover} />;
    case 'hotel':
      return <HotelSlide hotel={slide.hotel} />;
    case 'journey':
      return <JourneySlide data={data} />;
    case 'itinerary':
      return <ItinerarySlide slide={slide} data={data} />;
    case 'includes':
      return <IncludesSlide data={data} />;
    case 'price':
      return <PriceSlide data={data} />;
    case 'closing':
      return <ClosingSlide data={data} mode={mode} accepted={accepted} onAccept={onAccept} contactHref={contactHref} onClose={onClose} />;
  }
}

function tripNights(data: QuoteData) {
  if (data.departureDate && data.returnDate) {
    const n = Math.round((new Date(data.returnDate).getTime() - new Date(data.departureDate).getTime()) / 86_400_000);
    if (n > 0) return n;
  }
  return data.hotels.reduce((s, h) => s + (h.nights || 0), 0) || null;
}

function CoverSlide({ data, cover }: { data: QuoteData; cover: string | null }) {
  const firstName = data.clientName.split(/\s+/)[0];
  const nights = tripNights(data);
  return (
    <div className="absolute inset-0">
      {cover ? <KenBurns src={cover} /> : <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-sky-500 to-cyan-400" />}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-slate-950/30" />
      <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-6xl px-5 pb-28 sm:px-10 lg:px-20 lg:pb-20">
        <Rise>
          <p className="text-lg text-white/85 sm:text-2xl">Para {firstName} ✨</p>
        </Rise>
        <Rise delay={0.12}>
          <h1 className="mt-2 text-5xl font-black leading-[0.95] tracking-tight drop-shadow-lg sm:text-7xl lg:text-8xl">
            {data.destination ? (
              <>
                Tu viaje a<br />
                <span className="bg-gradient-to-r from-white via-sky-100 to-cyan-200 bg-clip-text text-transparent">{data.destination}</span>
              </>
            ) : (
              'Tu próximo viaje'
            )}
          </h1>
        </Rise>
        <Rise delay={0.26} className="mt-6 flex flex-wrap gap-2 text-sm sm:text-base">
          {data.departureDate && (
            <Chip icon={CalendarDays}>
              {fmt(data.departureDate, { day: 'numeric', month: 'short' })}
              {data.returnDate && ` — ${fmt(data.returnDate, { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </Chip>
          )}
          {nights && <Chip icon={Moon}>{plural(nights, 'noche', 'noches')}</Chip>}
          {(data.adults > 0 || data.children > 0) && (
            <Chip icon={Users}>
              {plural(data.adults, 'adulto', 'adultos')}
              {data.children > 0 && `, ${plural(data.children, 'menor', 'menores')}`}
            </Chip>
          )}
        </Rise>
      </div>
    </div>
  );
}

function Chip({ icon: Icon, children }: { icon: typeof CalendarDays; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur-md">
      <Icon className="h-4 w-4 text-sky-200" />
      {children}
    </span>
  );
}

function DestinationSlide({ data, photo }: { data: QuoteData; photo: string | null }) {
  return (
    <Frame>
      <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
        {photo && (
          <Rise className="relative aspect-[4/3] overflow-hidden rounded-3xl shadow-2xl shadow-black/40 lg:aspect-[4/5]">
            <KenBurns src={photo} />
          </Rise>
        )}
        <div className={cn(!photo && 'lg:col-span-2 lg:max-w-3xl')}>
          <Rise delay={0.08}>
            <Eyebrow>Tu destino</Eyebrow>
          </Rise>
          <Rise delay={0.16}>
            <h2 className="mt-3 text-4xl font-black leading-tight sm:text-6xl">{data.destination ?? 'Tu destino'}</h2>
          </Rise>
          <Rise delay={0.26}>
            <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-white/80 sm:text-lg">{data.destinationDescription}</p>
          </Rise>
        </div>
      </div>
    </Frame>
  );
}

/** Galeria del hotel: las fotos cambian solas y se pueden elegir con las miniaturas. */
function Gallery({ images, name }: { images: string[]; name: string }) {
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (images.length < 2 || reduce) return;
    const t = setInterval(() => setI((v) => (v + 1) % images.length), 4200);
    return () => clearInterval(t);
  }, [images.length, reduce]);

  if (!images.length) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500/40 to-sky-400/30">
        <BedDouble className="h-16 w-16 text-white/60" />
      </div>
    );
  }
  return (
    <div>
      <div className="relative aspect-[16/11] overflow-hidden rounded-3xl bg-slate-900 shadow-2xl shadow-black/40 lg:aspect-[4/3]">
        <AnimatePresence initial={false}>
          <motion.img
            key={i}
            src={images[i]}
            alt={`${name} — foto ${i + 1}`}
            className="absolute inset-0 h-full w-full object-cover"
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ opacity: { duration: 0.8 }, scale: { duration: 4.5, ease: 'linear' } }}
          />
        </AnimatePresence>
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {images.slice(0, 8).map((src, n) => (
            <button
              key={n}
              type="button"
              onClick={() => setI(n)}
              className={cn(
                'relative h-12 w-16 shrink-0 overflow-hidden rounded-lg ring-2 transition sm:h-14 sm:w-20',
                n === i ? 'ring-white' : 'opacity-60 ring-transparent hover:opacity-100',
              )}
              aria-label={`Ver foto ${n + 1}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HotelSlide({ hotel }: { hotel: Hotel }) {
  const people = hotel.adults + hotel.children;
  return (
    <Frame>
      <div className="grid items-center gap-7 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
        <Rise>
          <Gallery images={hotel.images} name={hotel.name} />
        </Rise>
        <div>
          <Rise delay={0.08}>
            <Eyebrow>Tu hospedaje{hotel.destination ? ` · ${hotel.destination}` : ''}</Eyebrow>
          </Rise>
          <Rise delay={0.14}>
            <h2 className="mt-3 text-3xl font-black leading-tight sm:text-5xl">{hotel.name}</h2>
            {(hotel.stars > 0 || hotel.diamonds > 0) && (
              <div className="mt-3 flex items-center gap-1 text-amber-300">
                {Array.from({ length: hotel.stars || 0 }).map((_, i) => (
                  <Star key={i} className="h-5 w-5 fill-current" />
                ))}
                {hotel.diamonds > 0 && <span className="ml-1 text-sm text-white/70">{'💎'.repeat(Math.min(hotel.diamonds, 5))}</span>}
              </div>
            )}
          </Rise>
          <Rise delay={0.22} className="mt-6 grid grid-cols-2 gap-2.5">
            {hotel.plan && <Fact icon={Utensils} label="Plan" value={hotel.plan} />}
            {hotel.roomType && <Fact icon={BedDouble} label="Habitación" value={hotel.roomType} />}
            {hotel.stayFrom && hotel.stayTo && (
              <Fact
                icon={CalendarDays}
                label="Fechas"
                value={`${fmt(hotel.stayFrom, { day: 'numeric', month: 'short' })} → ${fmt(hotel.stayTo, { day: 'numeric', month: 'short' })}`}
              />
            )}
            {hotel.nights && <Fact icon={Moon} label="Estancia" value={plural(hotel.nights, 'noche', 'noches')} />}
            {people > 0 && (
              <Fact
                icon={Users}
                label="Huéspedes"
                value={`${plural(hotel.adults, 'adulto', 'adultos')}${hotel.children ? `, ${plural(hotel.children, 'menor', 'menores')}` : ''}`}
              />
            )}
          </Rise>
          {hotel.includes.length > 0 && (
            <Rise delay={0.3} className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/50">Incluye</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {hotel.includes.slice(0, 10).map((item, i) => (
                  <li key={i} className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs text-emerald-100 sm:text-sm">
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    {item}
                  </li>
                ))}
              </ul>
            </Rise>
          )}
        </div>
      </div>
    </Frame>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Moon; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 backdrop-blur">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-white/50">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1 text-sm font-semibold leading-snug sm:text-base">{value}</p>
    </div>
  );
}

const time = (d: string | null) => (d ? new Date(d).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : null);

function JourneySlide({ data }: { data: QuoteData }) {
  type Row = { icon: typeof Plane; title: string; detail: string; when: string | null };
  const rows: Row[] = [
    ...data.flights.map((f) => ({
      icon: Plane,
      title: [f.origin, f.destination].filter(Boolean).join(' → ') || 'Vuelo',
      detail: [f.airline, f.flightNumber, f.flightClass].filter(Boolean).join(' · ') || (f.direction === 'IDA_Y_VUELTA' ? 'Viaje redondo' : 'Vuelo'),
      when: [f.date ? fmt(f.date, { weekday: 'short', day: 'numeric', month: 'short' }) : null, time(f.departureTime)].filter(Boolean).join(' · ') || null,
    })),
    ...data.transfers.map((t) => ({
      icon: Bus,
      title: [t.origin, t.destination].filter(Boolean).join(' → ') || 'Traslado',
      detail: [t.type ? `Transporte ${t.type.toLowerCase()}` : 'Traslado', t.people ? plural(t.people, 'persona', 'personas') : null]
        .filter(Boolean)
        .join(' · '),
      when: [t.date ? fmt(t.date, { weekday: 'short', day: 'numeric', month: 'short' }) : null, time(t.departureTime)].filter(Boolean).join(' · ') || null,
    })),
    ...data.tours.map((t) => ({
      icon: Compass,
      title: t.name,
      detail: t.people ? plural(t.people, 'persona', 'personas') : 'Tour',
      when: t.date ? fmt(t.date, { weekday: 'short', day: 'numeric', month: 'short' }) : null,
    })),
  ];
  return (
    <Frame>
      <Rise>
        <Eyebrow>Todo resuelto</Eyebrow>
      </Rise>
      <Rise delay={0.08}>
        <h2 className="mt-3 text-4xl font-black leading-tight sm:text-6xl">Tu viaje, paso a paso</h2>
      </Rise>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {rows.slice(0, 8).map((r, i) => (
          <Rise key={i} delay={0.14 + i * 0.06}>
            <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400">
                <r.icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="font-semibold leading-snug">{r.title}</p>
                <p className="text-sm text-white/65">{r.detail}</p>
                {r.when && <p className="mt-1 text-xs text-sky-200 first-letter:uppercase">{r.when}</p>}
              </div>
            </div>
          </Rise>
        ))}
      </div>
    </Frame>
  );
}

function ItinerarySlide({ slide, data }: { slide: Extract<Slide, { kind: 'itinerary' }>; data: QuoteData }) {
  const dateOf = (r: DayRange) => {
    const from = dayDate(data.departureDate, r.from - 1);
    if (!from) return null;
    const label = fmt(from, { weekday: 'short', day: 'numeric', month: 'short' });
    if (r.from === r.to) return label;
    const to = dayDate(data.departureDate, r.to - 1);
    return to ? `${label} — ${fmt(to, { weekday: 'short', day: 'numeric', month: 'short' })}` : label;
  };
  return (
    <Frame>
      <Rise>
        <Eyebrow>Itinerario{slide.pages > 1 ? ` · ${slide.page + 1} de ${slide.pages}` : ''}</Eyebrow>
      </Rise>
      <Rise delay={0.08}>
        <h2 className="mt-3 text-3xl font-black leading-tight sm:text-5xl">{data.itinerary?.title || 'Lo que vas a vivir'}</h2>
      </Rise>
      <ol className="mt-8 space-y-4">
        {slide.entries.map(({ range, day }, i) => (
          <Rise key={`${range.from}-${i}`} delay={0.16 + i * 0.1}>
            <li className="flex gap-4 rounded-3xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur sm:gap-5 sm:p-5">
              <span className="flex h-14 min-w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-400 px-2 font-black leading-none shadow-lg shadow-sky-500/20">
                <span className="text-[9px] font-semibold uppercase tracking-wider text-white/80">{range.from === range.to ? 'Día' : 'Días'}</span>
                <span className="mt-0.5 text-xl">{rangeNumber(range)}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-sky-200 first-letter:uppercase">{dateOf(range) ?? rangeLabel(range)}</p>
                <p className="mt-0.5 text-lg font-bold leading-snug sm:text-xl">{day.title || rangeLabel(range)}</p>
                <ServiceAgendaList
                  events={eventsForRange(data.agenda, range.from, range.to)}
                  variant="dark"
                  firstDay={range.from}
                  label={null}
                  className="mt-2"
                />
                {day.description && <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-white/75 sm:text-[15px]">{day.description}</p>}
                {day.note && <p className="mt-2 rounded-xl bg-amber-400/15 px-3 py-2 text-xs text-amber-100 sm:text-sm">⚠️ {day.note}</p>}
              </div>
            </li>
          </Rise>
        ))}
      </ol>
    </Frame>
  );
}

function IncludesSlide({ data }: { data: QuoteData }) {
  const it = data.itinerary!;
  return (
    <Frame>
      <Rise>
        <Eyebrow>Sin sorpresas</Eyebrow>
      </Rise>
      <Rise delay={0.08}>
        <h2 className="mt-3 text-4xl font-black leading-tight sm:text-6xl">Qué incluye tu paquete</h2>
      </Rise>
      <div className={cn('mt-8 grid gap-4', it.excludes.length > 0 && it.includes.length > 0 && 'lg:grid-cols-[1.4fr_1fr]')}>
        {it.includes.length > 0 && (
          <Rise delay={0.16} className="rounded-3xl border border-emerald-300/20 bg-emerald-400/10 p-5">
            <p className="font-bold text-emerald-200">Incluye</p>
            <ul className="mt-3 space-y-2">
              {it.includes.map((item, i) => (
                <li key={i} className="flex gap-2 text-sm leading-snug sm:text-base">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  {item}
                </li>
              ))}
            </ul>
          </Rise>
        )}
        {it.excludes.length > 0 && (
          <Rise delay={0.24} className="rounded-3xl border border-white/10 bg-white/[0.05] p-5">
            <p className="font-bold text-white/80">No incluye</p>
            <ul className="mt-3 space-y-2">
              {it.excludes.map((item, i) => (
                <li key={i} className="flex gap-2 text-sm leading-snug text-white/70 sm:text-base">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-white/40" />
                  {item}
                </li>
              ))}
            </ul>
          </Rise>
        )}
      </div>
    </Frame>
  );
}

const PRICE_ICON = { HOTEL: BedDouble, FLIGHT: Plane, TOUR: Compass, TRANSFER: Bus, OTHER: Tag } as const;

function PriceSlide({ data }: { data: QuoteData }) {
  const credit = data.paymentType !== 'CASH';
  const installments = data.payments.length;
  const sameAmount = installments > 0 && data.payments.every((p) => Math.abs(p.amount - data.payments[0].amount) < 1);
  const freq = FREQUENCY[data.paymentFrequency] ?? '';
  return (
    <Frame className="items-center text-center">
      <Rise>
        <Eyebrow>Tu inversión</Eyebrow>
      </Rise>
      {data.showTotal ? (
        <Rise delay={0.1}>
          <p
            className={cn(
              'mt-4 bg-gradient-to-r from-white via-sky-100 to-cyan-200 bg-clip-text font-black tabular-nums tracking-tight text-transparent',
              data.prices.length ? 'text-5xl sm:text-7xl' : 'text-6xl sm:text-8xl',
            )}
          >
            <AnimatedNumber value={data.total} format={(n) => money(n)} duration={1.4} />
          </p>
          <p className="mt-2 text-sm text-white/60 sm:text-base">
            Precio total{data.adults + data.children > 0 ? ` para ${plural(data.adults + data.children, 'viajero', 'viajeros')}` : ''}
          </p>
        </Rise>
      ) : (
        <Rise delay={0.1}>
          <h2 className="mt-3 text-4xl font-black leading-tight sm:text-6xl">Precio por servicio</h2>
        </Rise>
      )}

      {data.prices.length > 0 && (
        <Rise delay={0.2} className="mt-6 w-full max-w-2xl">
          <ul className="max-h-[38vh] space-y-2 overflow-y-auto pr-1 text-left [scrollbar-width:thin]">
            {data.prices.map((l, i) => {
              const Icon = PRICE_ICON[l.kind];
              return (
                <li key={i} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3 backdrop-blur">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-snug sm:text-base">{l.title}</p>
                    {l.detail && <p className="text-xs text-white/60 sm:text-sm">{l.detail}</p>}
                  </div>
                  <p className="shrink-0 text-base font-black tabular-nums sm:text-lg">{money(l.price)}</p>
                </li>
              );
            })}
          </ul>
        </Rise>
      )}

      {credit && (data.downPayment > 0 || installments > 0) ? (
        <Rise delay={0.3} className="mt-8 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
          {data.downPayment > 0 && (
            <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-5 backdrop-blur">
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-200">Aparta con</p>
              <p className="mt-1 text-3xl font-black">{money(data.downPayment)}</p>
            </div>
          )}
          {installments > 0 && (
            <div className={cn('rounded-3xl border border-white/10 bg-white/[0.07] p-5 backdrop-blur', !data.downPayment && 'sm:col-span-2')}>
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-200">Y el resto en</p>
              <p className="mt-1 text-2xl font-black leading-tight">
                {sameAmount ? `${plural(installments, 'pago', 'pagos')} ${freq}` : plural(installments, 'pago', 'pagos')}
              </p>
              {sameAmount && <p className="text-sm text-white/70">de {money(data.payments[0].amount)} cada uno</p>}
            </div>
          )}
        </Rise>
      ) : (
        <Rise delay={0.3} className="mt-6">
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/15 px-4 py-2 text-sm font-semibold text-emerald-100">
            <Check className="h-4 w-4" /> Pago de contado
          </span>
        </Rise>
      )}

      {credit && installments > 0 && !sameAmount && (
        <Rise delay={0.4} className="mt-4 w-full max-w-2xl">
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {data.payments.map((p) => (
              <div key={p.number} className="shrink-0 rounded-2xl bg-white/[0.06] px-3 py-2 text-left">
                <p className="text-[11px] text-white/50">Pago {p.number}</p>
                <p className="text-sm font-bold">{money(p.amount)}</p>
              </div>
            ))}
          </div>
        </Rise>
      )}

      {data.expirationDate && (
        <Rise delay={0.5} className="mt-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3.5 py-1.5 text-xs font-medium text-amber-100 sm:text-sm">
            <Clock className="h-3.5 w-3.5" /> Precio válido hasta el {fmt(data.expirationDate, { day: 'numeric', month: 'long' })}
          </span>
        </Rise>
      )}
    </Frame>
  );
}

function ClosingSlide({
  data,
  mode,
  accepted,
  onAccept,
  contactHref,
  onClose,
}: {
  data: QuoteData;
  mode: 'agent' | 'client';
  accepted: boolean;
  onAccept?: () => void;
  contactHref?: string | null;
  onClose: () => void;
}) {
  const firstName = data.clientName.split(/\s+/)[0];
  const agentName = data.agent?.name || data.agency.name;
  const expired = !!data.expirationDate && new Date(data.expirationDate).getTime() < Date.now() - 86_400_000;
  return (
    <Frame className="items-center text-center">
      <Rise>
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500 via-sky-400 to-cyan-300 shadow-xl shadow-sky-500/30">
          <Sparkles className="h-8 w-8" />
        </span>
      </Rise>
      <Rise delay={0.1}>
        <h2 className="mt-6 text-4xl font-black leading-tight sm:text-6xl">¿Listo para vivirlo, {firstName}?</h2>
      </Rise>
      <Rise delay={0.2}>
        <p className="mx-auto mt-4 max-w-xl text-base text-white/75 sm:text-lg">
          {data.destination ? `${data.destination} te está esperando. ` : ''}Aparta tu lugar y nosotros nos encargamos de todo lo demás.
        </p>
      </Rise>

      <Rise delay={0.3} className="mt-8 flex w-full max-w-md flex-col gap-2.5 sm:max-w-none sm:flex-row sm:justify-center">
        {mode === 'client' ? (
          <>
            {!expired && !accepted && onAccept && (
              <button
                type="button"
                onClick={onAccept}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 font-bold text-slate-900 shadow-xl transition hover:scale-[1.02] active:scale-[0.98]"
              >
                <Sparkles className="h-5 w-5 text-indigo-500" /> Quiero apartar
              </button>
            )}
            {accepted && (
              <span className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-400/20 px-6 py-3.5 font-semibold text-emerald-100">
                <Check className="h-5 w-5" /> Ya le avisamos a {agentName.split(/\s+/)[0]}
              </span>
            )}
            {contactHref && (
              <a
                href={contactHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-7 py-3.5 font-semibold backdrop-blur transition hover:bg-white/20"
              >
                <MessageCircle className="h-5 w-5 text-emerald-300" /> Tengo dudas
              </a>
            )}
            <button type="button" onClick={onClose} className="px-4 py-3 text-sm font-medium text-white/60 hover:text-white">
              Ver todos los detalles
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 font-bold text-slate-900 shadow-xl transition hover:scale-[1.02]"
          >
            <Check className="h-5 w-5 text-emerald-500" /> Terminar presentación
          </button>
        )}
      </Rise>

      <Rise delay={0.4} className="mt-10 flex items-center justify-center gap-3">
        {data.agent?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.agent.avatar} alt={agentName} className="h-11 w-11 rounded-full object-cover ring-2 ring-white/30" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-sky-400 font-bold">
            {agentName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="text-left">
          <p className="text-[11px] text-white/50">Te atiende</p>
          <p className="text-sm font-semibold">{agentName}</p>
          {agentName !== data.agency.name && <p className="text-xs text-white/50">{data.agency.name}</p>}
        </div>
      </Rise>
    </Frame>
  );
}
