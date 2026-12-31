'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { CalendarDays, CalendarPlus, Check, Clock, Download, Loader2, MapPin, Navigation, Shirt, X } from 'lucide-react';
import { COUNTRIES, DEFAULT_COUNTRY, formatPhone } from '@/lib/phone';
import type { InvitationEvent, InvitationGuest } from '@/lib/special-events';
import { gsap, MOTION_OK, ScrollTrigger, useScrollAnimation } from '@/lib/gsap-scroll';
import { BLOCK_PADS, FONTS, type BlockStyle, type DesignBlock, type EventDesign, type ImageFocus } from '@/lib/event-design';

const TZ = 'America/Mexico_City';

const fmtDay = (iso: string) => {
  const d = new Date(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
  return d.charAt(0).toUpperCase() + d.slice(1);
};
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: TZ });

/** Color de texto legible sobre el color de acento. */
function onColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#0f172a' : '#ffffff';
}

function icsFile(event: InvitationEvent) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = new Date(event.startsAt);
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  const esc = (v: string) => v.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const location = [event.venueName, event.address].filter(Boolean).join(', ');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NIIX//Eventos//ES',
    'BEGIN:VEVENT',
    `UID:${event.id}@travelflow`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(event.name)}`,
    location ? `LOCATION:${esc(location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

function download(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}

function Countdown({ startsAt, label, accent }: { startsAt: string; label: string; accent: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(startsAt).getTime() - (now ?? Date.now()));
  const parts = [
    { v: Math.floor(left / 86_400_000), l: 'días' },
    { v: Math.floor((left % 86_400_000) / 3_600_000), l: 'horas' },
    { v: Math.floor((left % 3_600_000) / 60_000), l: 'min' },
  ];
  return (
    <div className="text-center">
      {label && <p className="mb-3 text-sm uppercase tracking-[0.2em] opacity-70">{label}</p>}
      <div className="flex justify-center gap-3">
        {parts.map((p) => (
          <div key={p.l} className="min-w-[4.5rem] rounded-2xl px-3 py-3" style={{ background: `${accent}1f` }}>
            <p className="text-3xl font-bold tabular-nums" style={{ color: accent }}>
              {now === null ? '–' : p.v}
            </p>
            <p className="text-xs opacity-70">{p.l}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

interface Props {
  event: InvitationEvent;
  guest: InvitationGuest | null;
  design: EventDesign;
  invalidPass?: boolean;
  /** Vista previa del editor: no llama a las APIs */
  preview?: boolean;
  /** Bloque resaltado en el editor */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Editor: texto escrito directo sobre la vista previa (se guarda al salir del campo) */
  onEditText?: (id: string, field: string, value: string) => void;
  /** Editor: barrita de acciones sobre el bloque seleccionado */
  toolbar?: (b: DesignBlock) => ReactNode;
}

const FOCUS_POSITION: Record<ImageFocus, string> = { top: 'center top', center: 'center', bottom: 'center bottom' };

/** Pega solo texto plano (nada de HTML de otra pagina). */
function pastePlain(e: React.ClipboardEvent<HTMLElement>) {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
}

/** Invitacion con el diseño propio de la agencia (bloques). La confirmacion y el QR funcionan igual que en la de NIIX. */
export function CustomInvitation({ event, guest: initialGuest, design, invalidPass = false, preview = false, selectedId, onSelect, onEditText, toolbar }: Props) {
  const router = useRouter();
  const { theme } = design;
  const pageRef = useRef<HTMLDivElement>(null);

  // Cada bloque entra suave al aparecer en pantalla (en el editor no: ahi se edita)
  useScrollAnimation(
    pageRef,
    (mm, el) => {
      if (preview) return;
      mm.add(MOTION_OK, () => {
        const blocks = gsap.utils.toArray<HTMLElement>('[data-block-id]', el);
        gsap.set(blocks, { opacity: 0, y: 36, scale: 0.98 });
        ScrollTrigger.batch(blocks, {
          start: 'top bottom-=40',
          once: true,
          onEnter: (batch) =>
            gsap.to(batch, { opacity: 1, y: 0, scale: 1, duration: 0.8, stagger: 0.12, ease: 'power3.out', clearProps: 'transform,opacity' }),
        });
        // Por si el celular pausa el scroll (pestaña en segundo plano): nada se queda invisible
        const safety = window.setTimeout(() => {
          const stuck = blocks.filter((b) => Number(gsap.getProperty(b, 'opacity')) < 1 && b.getBoundingClientRect().top < window.innerHeight);
          if (stuck.length) gsap.to(stuck, { opacity: 1, y: 0, scale: 1, duration: 0.4, clearProps: 'transform,opacity' });
        }, 4000);
        return () => window.clearTimeout(safety);
      });
    },
    [preview, design.blocks.length]
  );

  /**
   * Props para escribir sobre la vista previa (solo en el bloque seleccionado del editor).
   * El cambio se guarda al salir del campo; `key` reinicia el nodo para que React no choque con lo escrito.
   */
  const editable = (
    b: DesignBlock,
    field: string,
    value: string,
    opts: { multiline?: boolean; placeholder?: string } = {}
  ): { key: string; props: React.HTMLAttributes<HTMLElement> & { 'data-placeholder'?: string } } => {
    if (!onEditText || selectedId !== b.id) return { key: `${b.id}-${field}`, props: {} };
    return {
      key: `${b.id}-${field}-${value}`,
      props: {
      contentEditable: true,
      suppressContentEditableWarning: true,
      spellCheck: true,
      'data-placeholder': opts.placeholder ?? 'Escribe aquí',
      className: 'cursor-text rounded outline-dashed outline-1 outline-offset-2 outline-sky-400/70 focus:outline-2 focus:outline-sky-500 empty:before:opacity-50 empty:before:content-[attr(data-placeholder)]',
      onPaste: pastePlain,
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Escape') {
          e.currentTarget.innerText = value;
          e.currentTarget.blur();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (opts.multiline) document.execCommand('insertText', false, '\n');
          else e.currentTarget.blur();
        }
      },
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        const next = e.currentTarget.innerText;
        if (next !== value) onEditText(b.id, field, next);
      },
      },
    };
  };

  const blockStyle = (s?: BlockStyle): React.CSSProperties | undefined => {
    if (!s) return undefined;
    const css: React.CSSProperties = {};
    if (s.bg) {
      css.background = s.bg;
      css.borderRadius = theme.rounded ? '1.5rem' : '0.25rem';
      css.padding = BLOCK_PADS[s.pad ?? 'md'].css;
    } else if (s.pad) css.padding = `${BLOCK_PADS[s.pad].css} 0`;
    if (s.color) css.color = s.color;
    return css;
  };
  const [guest, setGuest] = useState(initialGuest);
  const [country, setCountry] = useState(DEFAULT_COUNTRY.code);
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(invalidPass ? 'Tu link no es válido. Escribe tu teléfono para encontrar tu invitación.' : '');
  const [loading, setLoading] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const radius = theme.rounded ? '1.5rem' : '0.25rem';
  const accentText = onColor(theme.accent);
  const confirmed = guest?.status === 'CONFIRMED';

  useEffect(() => setGuest(initialGuest), [initialGuest]);

  const passUrl = useMemo(
    () => (guest && typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}?pase=${encodeURIComponent(guest.token)}` : ''),
    [guest]
  );
  useEffect(() => {
    if (!confirmed || !passUrl) return;
    QRCode.toDataURL(passUrl, { width: 480, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [confirmed, passUrl]);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview) return;
    const c = COUNTRIES.find((x) => x.code === country) ?? DEFAULT_COUNTRY;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/evento/${event.id}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: formatPhone(c, digits) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || 'No encontramos tu invitación');
      router.replace(`?pase=${encodeURIComponent(data.token)}`);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const respond = async (response: 'CONFIRMED' | 'DECLINED') => {
    if (!guest || preview) {
      if (guest && preview) setGuest({ ...guest, status: response });
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/evento/${event.id}/rsvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: guest.token, response }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || 'No se pudo guardar tu respuesta');
      setGuest({ ...guest, status: response });
    } finally {
      setLoading(false);
    }
  };

  const card = { background: theme.surface, borderRadius: radius } as const;
  const button = { background: theme.accent, color: accentText, borderRadius: theme.rounded ? '999px' : '0.375rem' } as const;

  const isEditing = (b: DesignBlock) => !!onEditText && selectedId === b.id;

  const render = (b: DesignBlock) => {
    switch (b.type) {
      case 'cover': {
        const title = editable(b, 'title', b.title, { placeholder: event.name });
        const subtitle = editable(b, 'subtitle', b.subtitle, { placeholder: 'Subtítulo (opcional)' });
        return (
          <div className="relative flex min-h-[22rem] items-end overflow-hidden" style={{ borderRadius: radius, background: theme.accent }}>
            {b.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.image} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: FOCUS_POSITION[b.focus ?? 'center'] }} />
            )}
            <div className="absolute inset-0" style={{ background: `linear-gradient(to top, rgba(0,0,0,${b.overlay / 100 + 0.15}), rgba(0,0,0,${b.overlay / 200}))` }} />
            <div className="relative w-full p-6 text-center text-white">
              <h1 key={title.key} {...title.props} className={`text-4xl font-bold leading-tight sm:text-5xl ${title.props.className ?? ''}`}>
                {isEditing(b) ? b.title : b.title || event.name}
              </h1>
              {(b.subtitle || isEditing(b)) && (
                <p key={subtitle.key} {...subtitle.props} className={`mt-2 text-lg opacity-90 ${subtitle.props.className ?? ''}`}>
                  {b.subtitle}
                </p>
              )}
            </div>
          </div>
        );
      }
      case 'text': {
        const text = editable(b, 'text', b.text, { multiline: true });
        return (
          <p
            key={text.key}
            {...text.props}
            className={`whitespace-pre-line leading-relaxed ${b.align === 'center' ? 'text-center' : 'text-left'} ${b.size === 'lg' ? 'text-2xl font-semibold' : b.size === 'sm' ? 'text-sm' : 'text-base'} ${text.props.className ?? ''}`}
          >
            {b.text}
          </p>
        );
      }
      case 'details':
        return (
          <div className="space-y-3 p-5" style={card}>
            <p className="flex items-center gap-3">
              <CalendarDays className="h-5 w-5 shrink-0" style={{ color: theme.accent }} />
              <span>{fmtDay(event.startsAt)}</span>
            </p>
            <p className="flex items-center gap-3">
              <Clock className="h-5 w-5 shrink-0" style={{ color: theme.accent }} />
              <span>{fmtTime(event.startsAt)}</span>
            </p>
            {event.venueName || event.address ? (
              <p className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0" style={{ color: theme.accent }} />
                <span>
                  {event.venueName && <b className="block">{event.venueName}</b>}
                  {event.address && <span className="text-sm opacity-80">{event.address}</span>}
                </span>
              </p>
            ) : (
              !guest && <p className="text-sm opacity-70">El lugar aparece cuando encuentres tu invitación.</p>
            )}
          </div>
        );
      case 'countdown':
        return <Countdown startsAt={event.startsAt} label={b.label} accent={theme.accent} />;
      case 'image':
        return b.image ? (
          <figure>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={b.image}
              alt={b.caption || ''}
              className="max-h-[32rem] w-full object-cover"
              style={{ borderRadius: radius, objectPosition: FOCUS_POSITION[b.focus ?? 'center'] }}
            />
            {(b.caption || isEditing(b)) &&
              (() => {
                const cap = editable(b, 'caption', b.caption, { placeholder: 'Pie de foto (opcional)' });
                return (
                  <figcaption key={cap.key} {...cap.props} className={`mt-2 text-center text-sm opacity-70 ${cap.props.className ?? ''}`}>
                    {b.caption}
                  </figcaption>
                );
              })()}
          </figure>
        ) : preview ? (
          <div className="flex h-40 items-center justify-center border-2 border-dashed text-sm opacity-60" style={{ borderRadius: radius }}>
            Sube una imagen
          </div>
        ) : null;
      case 'schedule':
        return (
          <div className="p-5" style={card}>
            {(b.title || isEditing(b)) &&
              (() => {
                const t = editable(b, 'title', b.title, { placeholder: 'Título' });
                return (
                  <h3 key={t.key} {...t.props} className={`mb-3 text-center text-xl font-bold ${t.props.className ?? ''}`}>
                    {b.title}
                  </h3>
                );
              })()}
            <ul className="space-y-2">
              {b.items.map((it, i) => (
                <li key={i} className="flex gap-4">
                  <span className="w-16 shrink-0 font-semibold tabular-nums" style={{ color: theme.accent }}>
                    {it.time}
                  </span>
                  <span>{it.label}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      case 'map':
        return event.googleMapsUrl || event.appleMapsUrl ? (
          <div className="flex flex-wrap justify-center gap-2">
            {event.googleMapsUrl && (
              <a href={event.googleMapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-5 py-3 font-semibold" style={button}>
                <Navigation className="h-4 w-4" /> Google Maps
              </a>
            )}
            {event.appleMapsUrl && (
              <a href={event.appleMapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-5 py-3 font-semibold" style={button}>
                <MapPin className="h-4 w-4" /> Apple Maps
              </a>
            )}
          </div>
        ) : null;
      case 'dresscode':
        return event.dressCode ? (
          <div className="flex items-center justify-center gap-3 p-4 text-center" style={card}>
            <Shirt className="h-5 w-5" style={{ color: theme.accent }} />
            <span>
              <span className="block text-xs uppercase tracking-widest opacity-70">Código de vestimenta</span>
              <b>{event.dressCode}</b>
            </span>
          </div>
        ) : null;
      case 'button':
        return b.url ? (
          <div className="text-center">
            <a href={b.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex px-6 py-3 font-semibold" style={button}>
              {b.label || 'Abrir'}
            </a>
          </div>
        ) : null;
      case 'spacer':
        return <div className={b.size === 'lg' ? 'h-16' : b.size === 'sm' ? 'h-4' : 'h-8'} />;
      case 'divider':
        return <hr className="mx-auto w-24 border-t-2" style={{ borderColor: theme.accent }} />;
      case 'rsvp':
        return (
          <div className="space-y-4 p-6 text-center" style={card}>
            {(b.title || isEditing(b)) &&
              (() => {
                const t = editable(b, 'title', b.title, { placeholder: 'Título' });
                return (
                  <h3 key={t.key} {...t.props} className={`text-2xl font-bold ${t.props.className ?? ''}`}>
                    {b.title}
                  </h3>
                );
              })()}
            {!guest ? (
              <form onSubmit={lookup} className="space-y-3">
                <p className="text-sm opacity-80">Escribe tu teléfono para encontrar tu invitación.</p>
                <div className="flex gap-2">
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    aria-label="País"
                    className="h-12 rounded-xl border bg-white px-2 text-slate-900"
                  >
                    {COUNTRIES.map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.code} +{x.dial}
                      </option>
                    ))}
                  </select>
                  <input
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={digits}
                    onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 15))}
                    placeholder="Tu teléfono"
                    className="h-12 min-w-0 flex-1 rounded-xl border bg-white px-3 text-slate-900"
                  />
                </div>
                <button type="submit" disabled={loading || digits.length < 7} className="inline-flex w-full items-center justify-center gap-2 px-5 py-3 font-semibold disabled:opacity-60" style={button}>
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Encontrar mi invitación
                </button>
              </form>
            ) : (
              <>
                <p className="text-lg">
                  Hola, <b>{guest.name}</b>
                </p>
                {event.closedReason && guest.status === 'PENDING' ? (
                  <p className="text-sm opacity-80">{event.closedReason}</p>
                ) : confirmed ? (
                  <div className="space-y-3">
                    <p className="inline-flex items-center gap-2 font-semibold" style={{ color: theme.accent }}>
                      <Check className="h-5 w-5" /> ¡Confirmaste tu asistencia!
                    </p>
                    {qr ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={qr} alt="Tu pase QR" className="mx-auto h-52 w-52 rounded-xl bg-white p-2" />
                        <p className="text-xs opacity-70">Muestra este QR en la entrada.</p>
                      </>
                    ) : (
                      preview && <div className="mx-auto flex h-52 w-52 items-center justify-center rounded-xl bg-white text-sm text-slate-400">QR del invitado</div>
                    )}
                    <div className="flex flex-wrap justify-center gap-2">
                      {qr && (
                        <button type="button" onClick={() => download(qr, `pase-${event.name}.png`)} className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold" style={button}>
                          <Download className="h-4 w-4" /> Guardar QR
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => download(URL.createObjectURL(new Blob([icsFile(event)], { type: 'text/calendar' })), 'evento.ics')}
                        className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold"
                      >
                        <CalendarPlus className="h-4 w-4" /> Agregar al calendario
                      </button>
                    </div>
                    {!event.closedReason && (
                      <button type="button" onClick={() => respond('DECLINED')} className="text-xs underline opacity-60">
                        Ya no podré asistir
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {guest.status === 'DECLINED' && <p className="text-sm opacity-80">Nos avisaste que no podrás asistir. ¿Cambiaste de planes?</p>}
                    <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                      <button type="button" disabled={loading} onClick={() => respond('CONFIRMED')} className="inline-flex items-center justify-center gap-2 px-6 py-3 font-semibold" style={button}>
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Confirmo mi asistencia
                      </button>
                      {guest.status !== 'DECLINED' && (
                        <button type="button" disabled={loading} onClick={() => respond('DECLINED')} className="inline-flex items-center justify-center gap-2 rounded-full border px-6 py-3 font-semibold">
                          <X className="h-4 w-4" /> No podré ir
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            {error && <p className="text-sm font-medium text-red-500">{error}</p>}
          </div>
        );
    }
  };

  return (
    <div
      ref={pageRef}
      className="min-h-full"
      style={{
        background: theme.background,
        color: theme.text,
        fontFamily: FONTS[theme.font].css,
        ...(theme.bgImage ? { backgroundImage: `url("${theme.bgImage}")`, backgroundSize: 'cover', backgroundAttachment: preview ? 'scroll' : 'fixed', backgroundPosition: 'center' } : {}),
      }}
    >
      <div className="mx-auto max-w-xl space-y-6 px-4 py-8">
        {design.blocks.map((b) => {
          const content = render(b);
          if (!content && !preview) return null;
          return (
            <section
              key={b.id}
              data-block-id={b.id}
              data-block-type={b.type}
              onClick={onSelect && selectedId !== b.id ? () => onSelect(b.id) : undefined}
              style={blockStyle(b.style)}
              className={
                onSelect
                  ? `relative rounded-2xl outline-offset-4 transition ${selectedId === b.id ? 'outline outline-2 outline-sky-500' : 'cursor-pointer hover:outline hover:outline-1 hover:outline-sky-300'}`
                  : undefined
              }
            >
              {selectedId === b.id && toolbar?.(b)}
              {content ?? <p className="py-3 text-center text-xs opacity-50">({b.type === 'map' ? 'Agrega los links de mapas en el evento' : 'Sin contenido todavía'})</p>}
            </section>
          );
        })}
        <p className="pt-4 text-center text-xs opacity-50">{event.agency.name}</p>
      </div>
    </div>
  );
}
