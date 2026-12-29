'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Bus, CalendarDays, Check, ChevronDown, Clock, Compass, Eye, FileText, Hotel, Loader2, MessageCircle, PenLine, Phone, Plane, Play, Sparkles, Tag, Users, Wallet, X } from 'lucide-react';
import { ItineraryView } from '@/components/itinerary/itinerary-view';
import { isItineraryEmpty } from '@/lib/itinerary';
import { useBackToClose } from '@/hooks/use-back-to-close';
import { daysUntil } from '@/lib/fixed-expense-rules';
import type { QuoteData } from '@/lib/client-portal';
import { cn } from '@/lib/utils';
import { MadeWithNiix } from './made-with';
import { SignaturePad, type SignaturePadHandle } from './signature-pad';
import { DepositAccounts, Reveal, Section, TripServices, fmtDate, money, whatsappLink } from './trip-portal';

// La presentacion (pantalla completa) solo se descarga si el cliente la abre
const QuotePresentation = dynamic(() => import('@/components/presentation/quote-presentation').then((m) => m.QuotePresentation), { ssr: false });

const FREQUENCY: Record<string, string> = { QUINCENAL: 'quincenales', MENSUAL: 'mensuales', PERSONALIZADO: '' };

const PRICE_ICON = { HOTEL: Hotel, FLIGHT: Plane, TOUR: Compass, TRANSFER: Bus, OTHER: Tag } as const;

/** Precio de cada servicio (solo si la agencia eligio mostrarlo). */
function PriceLines({ lines }: { lines: QuoteData['prices'] }) {
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100">
      <ul className="divide-y divide-slate-100">
        {lines.map((l, i) => {
          const Icon = PRICE_ICON[l.kind];
          return (
            <li key={i} className="flex items-start gap-3 p-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug text-slate-800">{l.title}</p>
                {l.detail && <p className="mt-0.5 text-xs leading-snug text-slate-500">{l.detail}</p>}
              </div>
              <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">{money(l.price)}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/**
 * Cotizacion para el cliente (/c/<token>): se ve bien en el celular, dice hasta
 * cuando es valida y tiene "Quiero apartar" (avisa al agente) y "Tengo dudas".
 */
export function QuotePortal({ data, token, preview = false, madeWith = null }: { data: QuoteData; token: string; preview?: boolean; madeWith?: string | null }) {
  const firstName = data.clientName.split(/\s+/)[0];
  const [accepted, setAccepted] = useState(!!data.acceptedAt);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [showBar, setShowBar] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  const [signName, setSignName] = useState(data.clientName);
  const [hasSignature, setHasSignature] = useState(false);
  const pad = useRef<SignaturePadHandle>(null);
  const [presenting, setPresenting] = useState(false);
  // "Atras" en el celular cierra la presentacion (no sale de la cotizacion)
  const closePresentation = useBackToClose(presenting, () => setPresenting(false));
  // ?ver=presentacion: el link abre directo en modo presentacion
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('ver') === 'presentacion') setPresenting(true);
  }, []);

  const cover = data.hotels.find((h) => h.images.length > 0)?.images[0] ?? null;
  const expiresIn = data.expirationDate ? daysUntil(data.expirationDate) : null;
  const expired = expiresIn !== null && expiresIn < 0;
  const agentName = data.agent?.name || data.agency.name;
  const contactPhone = data.agent?.phone || data.agency.phone;
  const place = data.destination ? ` a ${data.destination}` : '';
  const doubtsLink = whatsappLink(contactPhone, `Hola ${data.agent?.name?.split(/\s+/)[0] ?? ''}, soy ${data.clientName}. Tengo una duda sobre mi cotización${place} (folio ${data.folio}).`.replace('Hola ,', 'Hola,'));
  const bookLink = whatsappLink(contactPhone, `Hola, soy ${data.clientName}. ¡Quiero apartar mi viaje${place}! (folio ${data.folio}) ✈️`);
  const updateLink = whatsappLink(contactPhone, `Hola, soy ${data.clientName}. Mi cotización${place} (folio ${data.folio}) ya venció, ¿me la actualizas?`);

  const credit = data.paymentType !== 'CASH';
  const installments = data.payments.length;
  const sameAmount = installments > 0 && data.payments.every((p) => Math.abs(p.amount - data.payments[0].amount) < 1);
  const freq = FREQUENCY[data.paymentFrequency] ?? '';

  // Barra fija con el boton al bajar (celular)
  useEffect(() => {
    const onScroll = () => setShowBar(window.scrollY > 420);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const celebrate = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#6366f1', '#0ea5e9', '#22d3ee', '#fbbf24', '#34d399'];
    confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 }, colors });
    setTimeout(() => confetti({ particleCount: 80, spread: 110, origin: { y: 0.4 }, colors }), 350);
  };

  const accept = async (proof?: { name: string; signature: string | null }) => {
    if (preview) {
      setSignOpen(false);
      setError('Vista previa: este botón lo usa tu cliente.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await fetch(`/api/quote/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proof ?? {}),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo enviar, intenta de nuevo');
      setAccepted(true);
      setSignOpen(false);
      celebrate();
      setTimeout(() => document.getElementById('apartar')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const acceptButton = (className?: string) =>
    expired ? null : accepted ? (
      bookLink ? (
        <a
          href={bookLink}
          target="_blank"
          rel="noopener noreferrer"
          className={cn('inline-flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-6 py-3.5 font-bold text-white shadow-lg shadow-emerald-500/30', className)}
        >
          <MessageCircle className="h-5 w-5" /> Escribir a {agentName.split(/\s+/)[0]}
        </a>
      ) : null
    ) : (
      <button
        type="button"
        onClick={() => setSignOpen(true)}
        disabled={sending}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-cyan-400 px-6 py-3.5 font-bold text-white shadow-lg shadow-sky-500/30 transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-80',
          className
        )}
      >
        {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
        Quiero apartar
      </button>
    );

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-800">
      {presenting && (
        <QuotePresentation
          data={data}
          mode="client"
          accepted={accepted}
          contactHref={doubtsLink}
          onClose={closePresentation}
          onAccept={() => {
            closePresentation();
            setSignOpen(true);
          }}
        />
      )}
      {/* Aceptar con nombre y firma (la firma es opcional pero recomendada) */}
      <AnimatePresence>
        {signOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
            onClick={() => !sending && setSignOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Apartar mi viaje"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-lg font-bold text-slate-900">
                    <PenLine className="h-5 w-5 text-indigo-500" /> Apartar mi viaje
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    Confirmas que revisaste la cotización folio {data.folio}{data.showTotal ? ` por ${money(data.total)}` : ''}. No se te cobra nada todavía.
                  </p>
                </div>
                <button type="button" onClick={() => setSignOpen(false)} className="rounded-full p-1 text-slate-400 hover:bg-slate-100" aria-label="Cerrar">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">Tu nombre completo</span>
                <input
                  value={signName}
                  onChange={(e) => setSignName(e.target.value)}
                  maxLength={120}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                />
              </label>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-600">Tu firma (recomendada)</span>
                <SignaturePad ref={pad} onChange={setHasSignature} />
              </div>
              <button
                type="button"
                disabled={sending || !hasSignature || signName.trim().length < 3}
                onClick={() => accept({ name: signName.trim(), signature: pad.current?.toDataUrl() ?? null })}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-cyan-400 px-6 py-3.5 font-bold text-white shadow-lg shadow-sky-500/30 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
                Firmar y apartar
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => accept(signName.trim().length >= 3 ? { name: signName.trim(), signature: null } : undefined)}
                className="w-full text-center text-sm font-medium text-slate-500 underline-offset-2 hover:underline"
              >
                Apartar sin firmar
              </button>
              {error && <p className="text-center text-sm font-medium text-red-600">{error}</p>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {preview && (
        <div className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-400 px-3 py-1.5 text-center text-xs font-semibold text-amber-950">
          <Eye className="h-3.5 w-3.5" /> Vista previa: así la ve tu cliente. Tus visitas no cuentan.
        </div>
      )}

      {/* Portada */}
      <header className="relative overflow-hidden pb-28 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        {cover ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-105 object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-900/70 via-slate-900/40 to-indigo-950/80" />
          </>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-sky-500 to-cyan-400" />
        )}
        <div className="relative mx-auto max-w-2xl px-4">
          <div className="flex items-center justify-between">
            {data.agency.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={data.agency.logo} alt={data.agency.name} className="h-10 max-w-[160px] rounded-lg bg-white/90 object-contain p-1" />
            ) : (
              <span className="font-bold">{data.agency.name}</span>
            )}
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs backdrop-blur">Cotización · {data.folio}</span>
          </div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="mt-10">
            <p className="text-lg text-white/90">¡Hola, {firstName}! 👋</p>
            <h1 className="mt-1 text-3xl font-black leading-tight drop-shadow sm:text-5xl">
              {data.destination ? (
                <>
                  Tu viaje a <span className="whitespace-nowrap">{data.destination}</span>
                </>
              ) : (
                'Tu próximo viaje'
              )}
            </h1>
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              {data.departureDate && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 backdrop-blur">
                  <CalendarDays className="h-4 w-4" />
                  {fmtDate(data.departureDate, { day: 'numeric', month: 'short' })}
                  {data.returnDate && ` — ${fmtDate(data.returnDate, { day: 'numeric', month: 'short', year: 'numeric' })}`}
                </span>
              )}
              {(data.adults > 0 || data.children > 0) && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 backdrop-blur">
                  <Users className="h-4 w-4" />
                  {data.adults} adulto{data.adults === 1 ? '' : 's'}
                  {data.children > 0 && `, ${data.children} menor${data.children === 1 ? '' : 'es'}`}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPresenting(true)}
              className="mt-6 inline-flex items-center gap-2.5 rounded-full bg-white py-2 pl-2 pr-5 text-sm font-bold text-slate-900 shadow-xl shadow-black/20 transition-transform hover:scale-[1.03] active:scale-[0.98]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-sky-500 text-white">
                <Play className="h-4 w-4 translate-x-px fill-current" />
              </span>
              Ver presentación de tu viaje
            </button>
          </motion.div>
        </div>
      </header>

      <main className="relative mx-auto -mt-20 max-w-2xl space-y-5 px-4 pb-32">
        {/* Precio y botones */}
        <motion.section
          id="apartar"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="scroll-mt-6 rounded-3xl bg-white p-5 shadow-2xl shadow-indigo-900/10 sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            {data.showTotal ? (
              <div>
                <p className="text-sm text-slate-500">Precio total</p>
                <p className="bg-gradient-to-r from-indigo-600 to-sky-500 bg-clip-text text-4xl font-black tabular-nums text-transparent sm:text-5xl">{money(data.total)}</p>
              </div>
            ) : (
              <div>
                <p className="text-sm text-slate-500">Tu cotización</p>
                <p className="text-2xl font-black text-slate-900 sm:text-3xl">Precio por servicio</p>
              </div>
            )}
            {data.expirationDate && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold',
                  expired ? 'bg-red-50 text-red-600' : expiresIn !== null && expiresIn <= 3 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'
                )}
              >
                <Clock className="h-3.5 w-3.5" />
                {expired
                  ? `Venció el ${fmtDate(data.expirationDate, { day: 'numeric', month: 'short' })}`
                  : expiresIn === 0
                    ? 'Válida solo hoy'
                    : `Válida hasta el ${fmtDate(data.expirationDate, { day: 'numeric', month: 'short' })}${expiresIn !== null && expiresIn <= 3 ? ` · quedan ${expiresIn} día${expiresIn === 1 ? '' : 's'}` : ''}`}
              </span>
            )}
          </div>

          {data.prices.length > 0 && <PriceLines lines={data.prices} />}

          {credit && (data.downPayment > 0 || installments > 0) ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {data.downPayment > 0 && (
                <div className="rounded-2xl bg-indigo-50 p-3">
                  <p className="text-[11px] font-medium text-indigo-600">Aparta con</p>
                  <p className="text-xl font-bold text-indigo-900">{money(data.downPayment)}</p>
                </div>
              )}
              {installments > 0 && (
                <div className="rounded-2xl bg-sky-50 p-3">
                  <p className="text-[11px] font-medium text-sky-700">Y el resto en</p>
                  <p className="text-xl font-bold text-sky-900">
                    {sameAmount ? `${installments} pago${installments === 1 ? '' : 's'} ${freq} de ${money(data.payments[0].amount)}` : `${installments} pagos`}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <Wallet className="h-3.5 w-3.5" /> Pago de contado
            </p>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {expired ? (
              <motion.div key="expired" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-5 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
                Esta cotización ya venció y los precios pueden cambiar.
                {updateLink && (
                  <a href={updateLink} target="_blank" rel="noopener noreferrer" className="mt-3 flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 py-3 font-bold text-white">
                    <MessageCircle className="h-5 w-5" /> Pedir cotización actualizada
                  </a>
                )}
              </motion.div>
            ) : accepted ? (
              <motion.div key="accepted" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="mt-5 rounded-2xl bg-emerald-50 p-4">
                <p className="flex items-center gap-2 font-bold text-emerald-800">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Check className="h-4 w-4" />
                  </span>
                  ¡Listo! Ya le avisamos a {agentName.split(/\s+/)[0]}
                </p>
                <p className="mt-1 text-sm text-emerald-800/80">
                  Te contactará para apartar tu lugar{data.downPayment > 0 ? ` con ${money(data.downPayment)}` : ''}. Si quieres agilizarlo, escríbele ahora.
                </p>
                {acceptButton('mt-3 w-full')}
              </motion.div>
            ) : (
              <motion.div key="cta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-5 flex flex-col gap-2 sm:flex-row">
                {acceptButton('flex-1')}
                {doubtsLink && (
                  <a
                    href={doubtsLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-6 py-3.5 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <MessageCircle className="h-5 w-5 text-emerald-500" /> Tengo dudas
                  </a>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {error && <p className="mt-2 text-center text-sm font-medium text-red-600">{error}</p>}
          {!accepted && !expired && <p className="mt-3 text-center text-[11px] text-slate-400">«Quiero apartar» no te cobra nada: le avisa a tu agente para continuar.</p>}
        </motion.section>

        {/* Agente */}
        <Reveal className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-lg shadow-indigo-900/5">
          {data.agent?.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.agent.avatar} alt={agentName} className="h-12 w-12 rounded-full object-cover" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-sky-400 font-bold text-white">{initials(agentName)}</span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-slate-500">Te atiende</p>
            <p className="truncate font-semibold">{agentName}</p>
            <p className="truncate text-xs text-slate-500">{data.agency.name}</p>
          </div>
          {doubtsLink && (
            <a href={doubtsLink} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30">
              <MessageCircle className="h-5 w-5" />
            </a>
          )}
          {contactPhone && (
            <a href={`tel:${contactPhone.replace(/[^\d+]/g, '')}`} aria-label="Llamar" className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600">
              <Phone className="h-5 w-5" />
            </a>
          )}
        </Reveal>

        {/* Cuentas para el apartado (solo cuando ya dijo que si) */}
        {accepted && !expired && data.accounts.length > 0 && (
          <DepositAccounts accounts={data.accounts} note="Cuando hagas tu depósito, mándale el comprobante a tu agente por WhatsApp." />
        )}

        {data.destinationDescription && (
          <Section icon={Sparkles} title={data.destination ?? 'Tu destino'}>
            <p className="whitespace-pre-line text-sm text-slate-600">{data.destinationDescription}</p>
          </Section>
        )}

        <TripServices data={data} />

        {data.itinerary && !isItineraryEmpty(data.itinerary) && (
          <Reveal>
            <ItineraryView
              itinerary={data.itinerary}
              departureDate={data.departureDate}
              returnDate={data.returnDate}
              destination={data.destination}
              agenda={data.agenda}
              variant="portal"
            />
          </Reveal>
        )}

        {/* Plan de pagos */}
        {credit && (installments > 0 || data.downPayment > 0) && (
          <Section icon={CalendarDays} title="Así quedarían tus pagos">
            <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-0.5 before:bg-slate-100">
              {data.downPayment > 0 && (
                <li className="relative flex items-center gap-3">
                  <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-indigo-500 text-white">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="flex-1">
                    <p className="font-medium">Apartado</p>
                    <p className="text-xs text-slate-500">Para reservar tu lugar</p>
                  </div>
                  <p className="font-semibold">{money(data.downPayment)}</p>
                </li>
              )}
              {data.payments.map((p) => (
                <li key={p.number} className="relative flex items-center gap-3">
                  <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">{p.number}</span>
                  <div className="flex-1">
                    <p className="font-medium">Pago {p.number}</p>
                    <p className="text-xs text-slate-500">{fmtDate(p.dueDate, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                  </div>
                  <p className="font-semibold">{money(p.amount)}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-[11px] text-slate-400">Las fechas se ajustan al día en que apartes.</p>
          </Section>
        )}

        {data.notes && (
          <Section icon={FileText} title="Detalles">
            <p className="whitespace-pre-line text-sm text-slate-600">{data.notes}</p>
          </Section>
        )}

        {/* Politicas */}
        {data.agency.policies && (
          <Reveal className="overflow-hidden rounded-3xl bg-white shadow-lg shadow-indigo-900/5">
            <button type="button" onClick={() => setPoliciesOpen((v) => !v)} className="flex w-full items-center justify-between p-5 text-left font-bold">
              Políticas y condiciones
              <ChevronDown className={cn('h-5 w-5 transition-transform', policiesOpen && 'rotate-180')} />
            </button>
            <AnimatePresence initial={false}>
              {policiesOpen && (
                <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
                  <p className="whitespace-pre-line px-5 pb-5 text-sm text-slate-600">{data.agency.policies}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </Reveal>
        )}

        <p className="pt-4 text-center text-[11px] text-slate-400">
          {data.agency.name} · Cotización {data.folio}
          {data.expirationDate && !expired ? ` · precios válidos hasta el ${fmtDate(data.expirationDate)}` : ''}
        </p>
        {madeWith && <MadeWithNiix href={madeWith} />}
      </main>

      {/* Barra fija (celular) */}
      <AnimatePresence>
        {showBar && !expired && (
          <motion.div
            initial={{ y: 100 }}
            animate={{ y: 0 }}
            exit={{ y: 100 }}
            transition={{ type: 'spring', damping: 24, stiffness: 260 }}
            className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:hidden"
          >
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-slate-500">{accepted ? 'Ya le avisamos a tu agente' : data.showTotal ? 'Total' : 'Tu cotización'}</p>
                <p className="truncate font-black tabular-nums">{data.showTotal ? money(data.total) : `${data.prices.length} servicio${data.prices.length === 1 ? '' : 's'}`}</p>
              </div>
              {acceptButton('px-5 py-3 text-sm')}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
