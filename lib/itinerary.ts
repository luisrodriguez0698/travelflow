// Itinerario de una venta (y de una plantilla): dia por dia, que incluye, que no
// y las politicas del paquete. Se guarda como JSON en Booking.itinerary y
// PackageTemplate.itinerary. Logica pura (sin React) para usarla en el
// servidor, en el PDF y en las pruebas.

export interface ItineraryDay {
  title: string;
  description: string;
  /** "Nota importante" del dia (clima, minimo de personas…). */
  note?: string;
  /** Cuantos dias abarca la entrada ("Días 4 al 6" = 3). Sin valor = 1. */
  span?: number;
}

export interface Itinerary {
  /** Nombre del paquete, p. ej. "Paquete internacional Brasil Esencial". */
  title?: string;
  days: ItineraryDay[];
  includes: string[];
  excludes: string[];
  /** Politicas propias del paquete. Vacio = las politicas generales de la agencia. */
  policies?: string;
}

export const LIMITS = { days: 60, items: 60, title: 160, dayTitle: 160, description: 4000, note: 1500, item: 400, policies: 12000, span: 30 };

export const emptyItinerary = (): Itinerary => ({ title: '', days: [], includes: [], excludes: [], policies: '' });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

/**
 * Limpia lo que llega del cliente (o de la base de datos): solo campos conocidos,
 * texto plano con limite de largo. Devuelve null si no tiene nada.
 */
export function sanitizeItinerary(raw: unknown): Itinerary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const days = (Array.isArray(r.days) ? r.days : [])
    .slice(0, LIMITS.days)
    .map((d) => {
      const day = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
      const note = str(day.note, LIMITS.note);
      const span = Math.floor(Number(day.span));
      return {
        title: str(day.title, LIMITS.dayTitle),
        description: str(day.description, LIMITS.description),
        ...(note && { note }),
        ...(Number.isFinite(span) && span > 1 && { span: Math.min(span, LIMITS.span) }),
      };
    })
    .filter((d) => d.title || d.description || d.note);
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((x) => str(x, LIMITS.item))
      .filter(Boolean)
      .slice(0, LIMITS.items);
  const it: Itinerary = {
    title: str(r.title, LIMITS.title),
    days,
    includes: list(r.includes),
    excludes: list(r.excludes),
    policies: str(r.policies, LIMITS.policies),
  };
  return isItineraryEmpty(it) ? null : it;
}

export function isItineraryEmpty(it: Itinerary | null | undefined): boolean {
  return !it || (!it.title && it.days.length === 0 && it.includes.length === 0 && it.excludes.length === 0 && !it.policies);
}

/** Fecha de cada dia a partir de la salida (dia 1 = salida). */
export function dayDate(departure: string | Date | null | undefined, index: number): Date | null {
  if (!departure) return null;
  const d = new Date(departure);
  if (Number.isNaN(d.getTime())) return null;
  // Las fechas de la venta se guardan a medianoche UTC: se suma en UTC para no brincar de dia
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + index, 12));
}

/** Dias que abarca una entrada (1 si no se indica). */
export const daySpan = (d: Pick<ItineraryDay, 'span'>) => (d.span && d.span > 1 ? Math.min(Math.floor(d.span), LIMITS.span) : 1);

export interface DayRange {
  from: number;
  to: number;
}

/** Numero de dia con el que empieza y termina cada entrada: [{1,1}, {2,2}, {3,5}, {6,6}]. */
export function dayRanges(days: Pick<ItineraryDay, 'span'>[]): DayRange[] {
  let n = 1;
  return days.map((d) => {
    const s = daySpan(d);
    const r = { from: n, to: n + s - 1 };
    n += s;
    return r;
  });
}

/** Total de dias del viaje (sumando los rangos). */
export const totalDays = (it: Pick<Itinerary, 'days'> | null | undefined) => (it?.days ?? []).reduce((sum, d) => sum + daySpan(d), 0);

/** "Día 3", "Días 4 y 5", "Días 4 al 6" */
export const rangeLabel = (r: DayRange) => (r.from === r.to ? `Día ${r.from}` : r.to === r.from + 1 ? `Días ${r.from} y ${r.to}` : `Días ${r.from} al ${r.to}`);

/** Numero para la insignia: "3" o "4–6" */
export const rangeNumber = (r: DayRange) => (r.from === r.to ? String(r.from) : `${r.from}–${r.to}`);

/** Itinerario como texto para WhatsApp (*negritas* de WhatsApp). */
export function itineraryToText(it: Itinerary, opts: { departureDate?: string | Date | null; destination?: string | null } = {}): string {
  const out: string[] = [];
  const title = it.title || opts.destination;
  if (title) out.push(`✈️ *${title}*`, '');
  const ranges = dayRanges(it.days);
  it.days.forEach((d, i) => {
    out.push(`*${rangeLabel(ranges[i]).toUpperCase()}${d.title ? ` · ${d.title}` : ''}*`);
    if (d.description) out.push(d.description);
    if (d.note) out.push(...d.note.split('\n').map((l) => `⚠️ ${l}`));
    out.push('');
  });
  if (it.includes.length) out.push('✅ *Incluye*', ...it.includes.map((x) => `• ${x}`), '');
  if (it.excludes.length) out.push('❌ *No incluye*', ...it.excludes.map((x) => `• ${x}`), '');
  return out.join('\n').trim();
}

// ── Politicas: bloques con subtitulo (lineas en MAYUSCULAS) y parrafos ──

/** Linea en mayusculas dentro de un bloque (p. ej. "ANTICIPOS NO SON REEMBOLSABLES"): se resalta. */
export const isShoutLine = (line: string) => isHeadingLine(line);

export interface PolicyBlock {
  heading?: string;
  lines: string[];
}

const isHeadingLine = (line: string) => {
  const letters = line.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  return letters.length >= 4 && line.length <= 70 && letters === letters.toUpperCase() && !/[.!?]$/.test(line.trim());
};

export function policyBlocks(text: string | null | undefined): PolicyBlock[] {
  const blocks: PolicyBlock[] = [];
  let current: PolicyBlock = { lines: [] };
  for (const raw of (text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim().replace(/^[•●▪·*\-–]\s*/, '');
    if (!line) continue;
    // Subtitulo: linea en mayusculas que nombra una seccion (POLITICAS…, RESPONSABILIDADES…) o termina en ":"
    if (isHeadingLine(line) && (POLICY_RE.test(line) || /:$/.test(line))) {
      if (current.heading || current.lines.length) blocks.push(current);
      current = { heading: smartCase(line.replace(/:$/, '')), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading || current.lines.length) blocks.push(current);
  return blocks;
}

// ── "Pegar itinerario": convierte el texto de un PDF/Word/WhatsApp en dias ──

const SMALL_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'a', 'al', 'en', 'con', 'por', 'para', 'vía', 'via', 'o', 'u']);

/** "MÉXICO - RÍO DE JANEIRO" -> "México - Río de Janeiro". Siglas (CDMX, (GIG)) se respetan. */
export function smartCase(text: string): string {
  const letters = text.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return text.trim();
  let first = true;
  return text
    .trim()
    .split(/(\s+)/)
    .map((token) => {
      if (/^\s+$/.test(token)) return token;
      const core = token.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
      if (!core) {
        if (/^[-–—/]+$/.test(token)) first = true; // "MÉXICO - LA HABANA": despues del guion va con mayuscula
        return token;
      }
      const isAcronym = /^\(.*\)$/.test(token) || !/[AEIOUÁÉÍÓÚÜaeiouáéíóúü]/.test(core);
      let out: string;
      if (isAcronym) out = token;
      else if (!first && SMALL_WORDS.has(core.toLowerCase())) out = token.toLowerCase();
      // Mayuscula al inicio y despues de "-" o "/" (RÍO DE JANEIRO-CIUDAD DE MÉXICO)
      else out = token.toLowerCase().replace(/(^|[-/(])([^a-záéíóúüñ]*)([a-záéíóúüñ])/g, (_m, sep, pre, c) => `${sep}${pre}${c.toUpperCase()}`);
      first = false;
      return out;
    })
    .join('');
}

// Cada itinerario viene distinto (PDF del operador, Word, WhatsApp). El lector busca
// las marcas que casi todos usan y, si algo no le queda claro, no pierde el texto:
// lo deja en el dia y avisa en la vista previa para que la agencia lo revise.

const SEP_START = /^[\s.:\-–—)|·•>→,]+/;
const STARTS_WITH_SEP = /^\s*(?:[.:\-–—)|·•>→,]|$)/;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const capFirst = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** Quita adornos de WhatsApp/Word para reconocer encabezados: emojis, *negritas*, #, viñetas. */
function cleanHead(line: string): string {
  return line
    .normalize('NFC')
    .replace(/🔟/gu, '10')
    .replace(/(\d)\uFE0F?\u20E3/gu, '$1')
    .replace(/[*_~]/g, '')
    .replace(/^[^\p{L}\p{N}¿(]+/u, '')
    .trim();
}

// ── Encabezados de dia ──

/** "Día 1", "DÍA 01.", "Day 2", "Día N° 3", "Días 4 al 6", "Días 2, 3 y 4", "DÍAS 05-07" */
const DAY_NUM_RE =
  /^(?:d[ií]as?|days?)\s*(?:n[°º.o]?\s*|#\s*)?(\d{1,2}(?:\s*(?:,|y|al?|-|–|—|&|hasta(?:\s+el)?|to|and)\s*(?:d[ií]a\s*)?\d{1,2})*)(?:\s*[°º])?(?!\d)(?!\s*(?:de\s+\p{L}|\/|\.\d))(.*)$/iu;
/** "Día uno: Llegada" */
const WORD_NUM_RE = /^d[ií]a\s+(uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince)(?![\p{L}])(.*)$/iu;
/** "D1", "D01 - Cancún" */
const D_SHORT_RE = /^d0*(\d{1,2})(?![\d\p{L}])(.*)$/iu;
/** "1er día", "2do día", "3° día", "4to. día" */
const ORDINAL_NUM_RE = /^0*(\d{1,2})\s*(?:er|ero|era|ro|ra|do|da|to|ta|vo|va|mo|ma|no|na|[°ºª])\.?\s*d[ií]a(?![\p{L}])(.*)$/iu;
/** "Primer día", "Segundo día", "Décimo primer día" */
const ORDINAL_WORD_RE =
  /^(?:(d[eé]cim[oa])\s+)?(primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|s[eé]p?tim[oa]|octav[oa]|noven[oa]|d[eé]cim[oa]|und[eé]cim[oa]|duod[eé]cim[oa])\s+d[ií]a(?![\p{L}])(.*)$/iu;
/** "Último día", "Día final" */
const LAST_DAY_RE = /^(?:(?:[uú]ltimo|final)\s+d[ií]a|d[ií]a\s+final)(?![\p{L}])(.*)$/iu;
/** Lista numerada sin la palabra "día": "1. Llegada a Cancún" (solo si no hay otra forma) */
const LIST_DAY_RE = /^0*(\d{1,2})\s*[.)\-–]\s+(\S.*)$/u;

const NUM_WORDS: Record<string, number> = {
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
};
const ORD_WORDS: Record<string, number> = {
  primer: 1,
  primero: 1,
  primera: 1,
  segundo: 2,
  segunda: 2,
  tercer: 3,
  tercero: 3,
  tercera: 3,
  cuarto: 4,
  cuarta: 4,
  quinto: 5,
  quinta: 5,
  sexto: 6,
  sexta: 6,
  septimo: 7,
  septima: 7,
  setimo: 7,
  setima: 7,
  octavo: 8,
  octava: 8,
  noveno: 9,
  novena: 9,
  decimo: 10,
  decima: 10,
  undecimo: 11,
  undecima: 11,
  duodecimo: 12,
  duodecima: 12,
};

// Por fecha: "Lunes 12 de marzo: Llegada", "12/03 - Tour", "Martes"
const WEEKDAY = String.raw`(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)`;
const MONTH = String.raw`(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\.?`;
const DATE_HEAD_RE = new RegExp(
  String.raw`^(${WEEKDAY}\.?,?\s*)?(?:(\d{1,2})\s*(?:de\s+)?${MONTH}(?:\s*(?:de|del)?\s*\d{4})?|(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?)?(?![\p{L}\d])(.*)$`,
  'iu',
);
const MONTHS: Record<string, number> = {
  ene: 0,
  enero: 0,
  feb: 1,
  febrero: 1,
  mar: 2,
  marzo: 2,
  abr: 3,
  abril: 3,
  may: 4,
  mayo: 4,
  jun: 5,
  junio: 5,
  jul: 6,
  julio: 6,
  ago: 7,
  agosto: 7,
  sep: 8,
  sept: 8,
  septiembre: 8,
  setiembre: 8,
  oct: 9,
  octubre: 9,
  nov: 10,
  noviembre: 10,
  dic: 11,
  diciembre: 11,
};

interface Header {
  from: number;
  to: number;
  rest: string;
  date?: { d: number; m: number } | null;
}

/** Encabezados "debiles" (Primer día, D1…): solo si traen separador o son una linea corta tipo titulo. */
const headerish = (head: string, rest: string) => STARTS_WITH_SEP.test(rest) || (head.length <= 60 && !/[.,;]$/.test(head));

function numberedHeader(head: string, expected: number): Header | null {
  let m = head.match(DAY_NUM_RE);
  if (m) {
    const nums = (m[1].match(/\d+/g) ?? []).map(Number);
    const from = nums[0];
    let to = nums[nums.length - 1];
    if (!(to > from && to - from <= 14)) to = from;
    return from >= 1 ? { from, to, rest: m[2] } : null;
  }
  if ((m = head.match(WORD_NUM_RE)) && headerish(head, m[2])) {
    const n = NUM_WORDS[fold(m[1])];
    return n ? { from: n, to: n, rest: m[2] } : null;
  }
  if ((m = head.match(D_SHORT_RE)) && +m[1] >= 1 && headerish(head, m[2])) return { from: +m[1], to: +m[1], rest: m[2] };
  if ((m = head.match(ORDINAL_NUM_RE)) && +m[1] >= 1 && headerish(head, m[2])) {
    return { from: +m[1], to: +m[1], rest: m[2] };
  }
  if ((m = head.match(ORDINAL_WORD_RE)) && headerish(head, m[3])) {
    const n = (ORD_WORDS[fold(m[2])] ?? 0) + (m[1] ? 10 : 0);
    return n ? { from: n, to: n, rest: m[3] } : null;
  }
  if ((m = head.match(LAST_DAY_RE)) && headerish(head, m[1])) return { from: expected, to: expected, rest: m[1] };
  return null;
}

function dateHeader(head: string): Header | null {
  if (!/^[\p{Lu}\d]/u.test(head)) return null; // "lunes por la mañana…" a media frase no es encabezado
  const m = head.match(DATE_HEAD_RE);
  if (!m) return null;
  const [, wd, d1, mon, d2, m2, rest = ''] = m;
  if (!wd && !d1 && !d2) return null;
  if (!STARTS_WITH_SEP.test(rest) && (head.length > 70 || /[.,;]$/.test(head))) return null;
  const day = Number(d1 ?? d2);
  const month = mon ? MONTHS[fold(mon).replace('.', '')] : m2 ? Number(m2) - 1 : NaN;
  const date = day >= 1 && day <= 31 && month >= 0 && month <= 11 ? { d: day, m: month } : null;
  // Sin titulo: la fecha misma es el titulo del dia
  return { from: 0, to: 0, rest: rest.trim() ? rest : head.slice(0, head.length - rest.length), date };
}

type Mode = 'numbered' | 'date' | 'list' | 'none';

function detectMode(heads: string[]): Mode {
  if (heads.some((h) => h && numberedHeader(h, 1))) return 'numbered';
  if (heads.filter((h) => h && dateHeader(h)).length >= 2) return 'date';
  let seq = 1;
  for (const h of heads) {
    if (SECTION_RES.some((re) => re.test(h))) break;
    const m = h.match(LIST_DAY_RE);
    if (m && +m[1] === seq) seq++;
  }
  return seq >= 3 ? 'list' : 'none';
}

/** "Llegada a Cancún. Traslado al hotel y tarde libre." -> titulo corto + inicio de la descripcion */
function splitTitle(rest: string): { title: string; extra: string } {
  const t = rest
    .replace(SEP_START, '')
    .replace(/^\(([^)]{0,40})\)\s*[.:\-–—|·]*\s*/, (all, inner: string) =>
      /\d|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo/i.test(inner) ? '' : all,
    )
    .replace(/[\s*_~]+$/, '')
    .trim();
  if (t.length > 70) {
    const m = t.match(/^(.{3,70}?[.:!])\s+(\S.*)$/);
    return m ? { title: m[1].replace(/[.:]$/, ''), extra: m[2] } : { title: '', extra: t };
  }
  return { title: t.replace(/[.:]\s*$/, ''), extra: '' };
}

// ── Secciones ──

const NOUN = String.raw`(?:paquete|tour|precio|programa|viaje|plan|circuito|tarifa|costo|servicios?)`;
const DET = String.raw`(?:(?:el|la|los|tu|su|este|esta|nuestro|nuestra)\s+)`;
const listHead = (verb: string) =>
  new RegExp(String.raw`^¿?\s*(?:(?:qu[eé]|lo\s+que)\s+)?${DET}?(?:${NOUN}\s+)?(?:${verb})(?:\s+${DET}?${NOUN})?\s*\??(?:\s*[:\-–—]\s*(.*))?\s*$`, 'iu');
/** "NO INCLUYE", "El precio no incluye:", "Servicios no incluidos", "No incluido: propinas, seguro" */
const EXCLUDES_RE = listHead(String.raw`no\s+(?:se\s+)?incluyen?|no\s+incluid[oa]s?|no\s+est[aá]n?\s+incluid[oa]s?|excluye|exclusiones`);
/** "INCLUYE", "¿Qué incluye?", "Tu paquete incluye:", "Servicios incluidos", "Incluye: vuelo, hotel y traslados" */
const INCLUDES_RE = listHead(String.raw`incluyen?|incluid[oa]s?|incluimos|est[aá]n?\s+incluid[oa]s?`);
const OPTIONALS_RE = /^(?:(?:tours?|excursiones|actividades|servicios)\s+)?opcional(?:es)?\s*:?$/iu;
const HOTELS_RE = /^hoteles?(?:\s+(?:previstos|contemplados|seleccionados|sugeridos|propuestos|confirmados|cotizados|o\s+similares?))*\s*:?$/iu;
const PRICE_RE = /^(?:precios?|tarifas?|costos?)(?![\p{L}])/iu;
const POLICY_RE =
  /^\s*(POL[IÍ]TICAS?|CONDICIONES|RESPONSABILIDADES|T[EÉ]RMINOS|REQUISITOS|IMPORTANTE\s*:?$|CANCELACI[OÓ]N|CANCELACIONES|OBSERVACIONES|RECOMENDACIONES|NOTAS?\s+IMPORTANTES?|DOCUMENTACI[OÓ]N|DOCUMENTOS|FORMAS?\s+DE\s+PAGO|RESTRICCIONES)/i;
const END_RE = /^\s*(FIN\s+DE\s+(NUESTROS|LOS)\s+SERVICIOS|DESCRIPCI[OÓ]N\s+DEL\s+ITINERARIO)/i;
const SECTION_RES = [EXCLUDES_RE, INCLUDES_RE, OPTIONALS_RE, HOTELS_RE, POLICY_RE];

const sectionBase = (head: string) => !/[.!?]$/.test(head) && head.length <= 70 && !/:\s*\S/.test(head);
/** Titulo de seccion: en MAYUSCULAS o terminado en ":" sin nada despues. */
const isSectionLine = (head: string) => sectionBase(head) && (isHeadingLine(head) || /:$/.test(head));
/** "Políticas de cancelación" tambien cuenta aunque venga en minusculas. */
const isPolicyHeading = (head: string) =>
  POLICY_RE.test(head) && sectionBase(head) && (isHeadingLine(head) || /:$/.test(head) || /^pol[ií]ticas?(?![\p{L}])/iu.test(head));

/** Lineas que no son el titulo del paquete aunque vayan al principio. */
const GENERIC_TITLE =
  /^(?:itinerario|programa|descripci[oó]n|detalle)(?:\s+(?:de|del)\s+(?:viaje|tour|paquete|itinerario))?(?:\s+(?:por|d[ií]a\s+a)\s+d[ií]a)?\s*:?$/i;
const INFO_LINE = /^(?:nombres?|pasajeros?|fechas?|salida|regreso|adultos?|menores|\d+\s+(?:adultos?|personas?|pax))(?![\p{L}])/iu;

// ── Texto de cada dia ──

/** "*Como minimo 2 personas" / "Nota importante:" / "⚠️ …" = nota del dia */
const NOTE_RE = /^\s*(?:\*+\s*)?((?:nota(?:\s+importante)?|importante|atenci[oó]n)\s*:)\s*/i;
const WARN_RE = /^\s*\u26A0\uFE0F?\s*/u;
/** *Texto corto* de WhatsApp = negrita (un subtitulo). Si es largo, el "*" marca una nota. */
const BOLD_LINE = /^\*([^*\s][^*]{0,58}?)\*\s*$/;
/** Lineas que empiezan un parrafo propio aunque no haya linea en blanco antes. */
const STARTS_PARAGRAPH = /^(?:\*|\u26A0|nota\b|importante\s*:|atenci[oó]n\s*:|opcional\b|excursi[oó]n\s+opcional\b)/iu;
/** Renglones que van solos: viñetas, horarios ("08:00 Desayuno") y lineas con emoji de WhatsApp. */
const OWN_LINE = /^(?:[•●▪·\-–—✓✔➤►▶→]\s*|\d{1,2}[:.]\d{2}\s*(?:hrs?\.?|h\b|am\b|pm\b)?|\p{Extended_Pictographic})/u;
const LINE_BULLET = /^[•●▪·\-–—✓✔➤►▶→]\s*/;

/** Une las lineas "cortadas" de un PDF en parrafos y respeta listas y horarios. */
function paragraphs(lines: string[]): string[] {
  const out: string[] = [];
  let buf = '';
  let list = false;
  const flush = () => {
    if (buf) out.push(buf);
    buf = '';
    list = false;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const bold = line.match(BOLD_LINE);
    if (bold) {
      flush();
      out.push(bold[1].trim());
      continue;
    }
    const head = cleanHead(line);
    if (INCLUDES_RE.test(head) || EXCLUDES_RE.test(head)) {
      // "Incluye: …" / "No incluye: …" van en su propio renglon
      flush();
      out.push(head);
      continue;
    }
    if (STARTS_PARAGRAPH.test(line)) {
      flush();
      buf = line;
      continue;
    }
    if (OWN_LINE.test(line)) {
      const item = line.replace(LINE_BULLET, '• ');
      if (list) buf += `\n${item}`;
      else {
        flush();
        buf = item;
        list = true;
      }
      continue;
    }
    if (list && !/^\p{Ll}/u.test(line)) flush(); // despues de una lista, un renglon con mayuscula es parrafo nuevo
    buf = buf ? `${buf} ${line}` : line;
  }
  flush();
  return out.map((p) =>
    p
      .replace(/(\s)\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=[\s.,;:!?]|$)/g, '$1$2') // *negritas* de WhatsApp a media linea
      .split('\n')
      .map((l) => l.replace(/[ \t]{2,}/g, ' ').trim())
      .join('\n')
      .trim(),
  );
}

const LIST_BULLET = /^\s*(?:[•●▪·*\-–—✓✔☑✅❌✗✘×+➤►▶→]|\p{Extended_Pictographic}\uFE0F?|\d{1,2}[.)](?!\d))\s*/u;

/** "Vuelo, hotel 4 noches y traslados" -> ["Vuelo", "Hotel 4 noches", "Traslados"] */
function splitInline(s: string): string[] {
  const parts = s
    .split(/\s*;\s*|,(?!\d)\s*|\s+[•·|]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const m = parts[parts.length - 1].match(/^(.+?)\s+y\s+(.+)$/i);
    if (m && m[2].split(/\s+/).length <= 6) parts.splice(parts.length - 1, 1, m[1], m[2]);
  }
  return parts.map((p) => capFirst(p.replace(/[.;]$/, '').trim())).filter(Boolean);
}

function listItems(lines: string[]): string[] {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  const bulleted = clean.some((l) => LIST_BULLET.test(l));
  const items: string[] = [];
  for (const line of clean) {
    const text = line.replace(LIST_BULLET, '').trim();
    if (!text) continue;
    const prev = items[items.length - 1];
    // Con viñetas: un renglon sin viñeta continua el punto anterior. Sin viñetas: cada renglon es un punto,
    // salvo que el PDF lo haya cortado (empieza en minuscula o el anterior acaba en coma).
    const continues = prev !== undefined && (bulleted ? !LIST_BULLET.test(line) : /^\p{Ll}/u.test(text) || /[,;]$/.test(prev));
    if (continues) items[items.length - 1] = `${prev} ${text}`;
    else items.push(text);
  }
  let out = items
    .map((i) =>
      i
        .replace(/\s{2,}/g, ' ')
        .replace(/(?<!\d)\*+$/, '')
        .trim(),
    )
    .filter(Boolean);
  if (out.length === 1 && !bulleted) {
    const parts = splitInline(out[0]);
    if (parts.length >= 2) out = parts;
  }
  return out.map(capFirst);
}

export interface ParsedItinerary {
  itinerary: Itinerary;
  /** Avisos para mostrar en la vista previa (dias que faltaban, precios omitidos…). */
  warnings: string[];
}

const PRICE_WARNING = 'Quité los precios del texto: lo que paga tu cliente se toma de la venta, así no hay dos precios distintos.';

export function parseItineraryText(text: string): ParsedItinerary {
  const lines = text.normalize('NFC').replace(/\r\n?/g, '\n').split('\n');
  const heads = lines.map(cleanHead);
  const mode = detectMode(heads);
  const it = emptyItinerary();
  const warnings = new Set<string>();

  type Section = 'intro' | 'day' | 'includes' | 'excludes' | 'policies' | 'hotels' | 'skip';
  type Block = { kind: 'includes' | 'excludes'; lines: string[]; inDay: boolean; optional: boolean };
  let section = 'intro' as Section;
  let cur = null as { title: string; lines: string[]; span: number } | null;
  let block = null as Block | null;
  let expected = 1; // numero del siguiente dia (sin contar el dia abierto)
  let lastStart = 0; // numero con el que empezo el ultimo dia
  let prevDate = null as { d: number; m: number } | null;
  const intro: string[] = [];
  const inc: string[] = [];
  const exc: string[] = [];
  const pol: string[] = [];
  const hotels: string[] = [];

  const flushDay = () => {
    if (!cur) return;
    const notes: string[] = [];
    const body: string[] = [];
    for (const p of paragraphs(cur.lines)) {
      if (NOTE_RE.test(p)) notes.push(p.replace(NOTE_RE, '').trim());
      else if (WARN_RE.test(p)) notes.push(p.replace(WARN_RE, '').replace(NOTE_RE, '').trim());
      else if (/^\*/.test(p))
        notes.push(
          p
            .replace(/^\*+\s*/, '')
            .replace(/\*+$/, '')
            .trim(),
        );
      else body.push(p);
    }
    const note = notes.filter(Boolean).join('\n');
    it.days.push({ title: smartCase(cur.title), description: body.join('\n\n'), ...(note && { note }), ...(cur.span > 1 && { span: cur.span }) });
    expected += cur.span;
    cur = null;
  };

  // Una lista que salio dentro de un dia y despues siguen mas dias era de ese dia: vuelve a su descripcion
  const closeBlock = (resumingDays: boolean) => {
    if (!block) return;
    const items = listItems(block.lines);
    const last = it.days[it.days.length - 1];
    if (resumingDays && block.inDay && last && items.length) {
      const label = block.kind === 'includes' ? 'Incluye' : block.optional ? 'Opcional' : 'No incluye';
      const line = `${label}: ${items.map((x) => x.replace(/\.$/, '')).join(', ')}.`;
      last.description = [last.description, line].filter(Boolean).join('\n\n');
    } else {
      (block.kind === 'includes' ? inc : exc).push(...items.map((x) => (block?.optional ? `Opcional: ${x}` : x)));
    }
    block = null;
  };

  const openSection = (next: Section) => {
    flushDay();
    closeBlock(false);
    section = next;
  };

  const startDay = (h: Header) => {
    flushDay();
    closeBlock(true);
    let from = h.from;
    if (from > expected && from - expected <= 14) {
      // Faltan dias en el texto: se agregan como libres para que la numeracion y las fechas cuadren
      const gap = from - expected;
      it.days.push({ title: gap === 1 ? 'Día libre' : 'Días libres', description: '', ...(gap > 1 && { span: gap }) });
      warnings.add(
        gap === 1
          ? `No venía el día ${expected}: lo agregué como «Día libre» para que lo revises.`
          : `No venían los días ${expected} al ${from - 1}: los agregué como «Días libres» para que los revises.`,
      );
      expected = from;
    } else if (from !== expected) {
      if (from < expected && it.days.length) warnings.add('Algunos días venían repetidos o en desorden; los dejé en el orden del texto. Revisa la numeración.');
      from = expected;
    }
    lastStart = from;
    const { title, extra } = splitTitle(h.rest);
    cur = { title, lines: extra ? [extra] : [], span: Math.max(1, h.to - h.from + 1) };
    section = 'day';
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const head = heads[i];

    // ¿Empieza un dia?
    const nextNumber = expected + (cur?.span ?? 0);
    let h: Header | null = null;
    if (head) {
      if (mode === 'numbered') h = numberedHeader(head, nextNumber);
      else if (mode === 'date') {
        const d = dateHeader(head);
        if (d) {
          let from = nextNumber;
          if (d.date && prevDate && lastStart) {
            const diff = Math.round((Date.UTC(2001, d.date.m, d.date.d) - Date.UTC(2001, prevDate.m, prevDate.d)) / 86_400_000);
            const days = diff < 0 ? diff + 365 : diff; // diciembre -> enero
            if (days >= 1 && days <= 14) from = lastStart + days;
          }
          h = { ...d, from, to: from };
        }
      } else if (mode === 'list') {
        const m = head.match(LIST_DAY_RE);
        if (m && +m[1] === nextNumber) h = { from: +m[1], to: +m[1], rest: m[2] };
      }
    }
    // Fuera de los dias (incluye, politicas…) solo cuenta si es justo el dia que sigue:
    // asi "Días 30 a 15 antes de la salida" en las politicas no se vuelve un dia
    const inBody = section === 'intro' || section === 'day' || section === 'skip';
    if (h && (inBody || (h.from === nextNumber && (STARTS_WITH_SEP.test(h.rest) || isHeadingLine(head))))) {
      if (mode === 'date') {
        if (it.days.length === 0 && !cur) warnings.add('Tomé los días por su fecha. Las fechas que verá tu cliente salen de la fecha de salida de la venta.');
        prevDate = h.date ?? null;
      }
      startDay(h);
      continue;
    }

    if (head) {
      const ex = head.match(EXCLUDES_RE);
      const incl = ex ? null : head.match(INCLUDES_RE);
      const lm = ex ?? incl;
      if (lm) {
        const kind = ex ? 'excludes' : 'includes';
        const content = (lm[1] ?? '').trim();
        if (!content) {
          const inDay = section === 'day';
          openSection(kind);
          block = { kind, lines: [], inDay, optional: false };
          continue;
        }
        if (section !== 'day') {
          openSection(kind);
          block = { kind, lines: splitInline(content).map((x) => `• ${x}`), inDay: false, optional: false };
          continue;
        }
        // "Incluye: desayuno y cena" dentro de un dia se queda en ese dia (se revisa al final)
      } else if (OPTIONALS_RE.test(head)) {
        const inDay = section === 'day';
        openSection('excludes');
        block = { kind: 'excludes', lines: [], inDay, optional: true };
        continue;
      } else if (HOTELS_RE.test(head)) {
        openSection('hotels');
        continue;
      } else if (PRICE_RE.test(head) && isSectionLine(head)) {
        openSection('skip');
        warnings.add(PRICE_WARNING);
        continue;
      } else if (PRICE_RE.test(head) && /\d/.test(head) && section !== 'day') {
        warnings.add(PRICE_WARNING);
        continue;
      } else if (isPolicyHeading(head)) {
        openSection('policies');
        pol.push(line.trim());
        continue;
      } else if (END_RE.test(line)) {
        openSection('skip');
        continue;
      }
    }

    if (section === 'intro') intro.push(line);
    else if (section === 'day') cur?.lines.push(line);
    else if (section === 'includes' || section === 'excludes') block?.lines.push(line);
    else if (section === 'policies') pol.push(line.trim());
    else if (section === 'hotels') hotels.push(line);
  }
  flushDay();
  closeBlock(false);

  // "Incluye: …" / "No incluye: …" al final del ultimo dia casi siempre es del paquete completo
  const lastDay = it.days[it.days.length - 1];
  if (lastDay) {
    const rows = lastDay.description.split('\n');
    while (rows.length) {
      const row = cleanHead(rows[rows.length - 1]);
      if (!row) {
        rows.pop();
        continue;
      }
      const e = row.match(EXCLUDES_RE);
      const n = e ? null : row.match(INCLUDES_RE);
      const content = (e ?? n)?.[1]?.trim();
      const target = e ? exc : inc;
      if (!content || target.length) break;
      target.push(...splitInline(content));
      rows.pop();
    }
    lastDay.description = rows.join('\n').trim();
  }

  // Titulo: la primera linea del encabezado (fechas y pasajeros ya estan en la venta)
  const firstIntro = intro.map(cleanHead).find((l) => l && !GENERIC_TITLE.test(l) && !INFO_LINE.test(l));
  if (firstIntro && firstIntro.length <= LIMITS.title && mode !== 'none') it.title = smartCase(firstIntro.replace(/[:.]$/, ''));
  const hotel = (x: string) => {
    const m = x.match(/^([^:]{2,40}):\s*(.+)$/);
    if (m) return `Hotel en ${m[1]}: ${m[2]}`; // "Lima: Casa Andina"
    return /hotel|hospedaje|alojamiento/i.test(x) ? x : `Hotel: ${x}`;
  };
  it.includes = [...inc, ...listItems(hotels).map(hotel)];
  it.excludes = exc;
  it.policies = pol
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (it.days.length === 0) {
    warnings.add('No encontré los días. Revisa que cada uno empiece con "Día 1", "Día 2"… o con su fecha (p. ej. "Lunes 12 de marzo").');
    // Sin dias: el texto completo queda como un solo dia para no perderlo
    const all = paragraphs(intro).join('\n\n');
    if (all) it.days.push({ title: 'Itinerario', description: all });
  }
  return { itinerary: sanitizeItinerary(it) ?? emptyItinerary(), warnings: [...warnings] };
}
