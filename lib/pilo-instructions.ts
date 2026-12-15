// "Instrucciones para Pilo": lo que cada agencia le cuenta a Pilo IA (tono, politicas, preguntas frecuentes).
// Sin dependencias de servidor: lo usan la API y la pantalla de Configuracion.

export const PILO_FIELDS = ['piloTone', 'piloPolicies', 'piloFaq'] as const;
export type PiloField = (typeof PILO_FIELDS)[number];
export type PiloInstructions = Record<PiloField, string>;

export const PILO_MAX = 2000;

export const PILO_FIELD_INFO: Record<PiloField, { title: string; hint: string; placeholder: string }> = {
  piloTone: {
    title: 'Tono y estilo',
    hint: 'Cómo quieres que le hable a tus clientes.',
    placeholder: 'Ej. Háblale de usted. Somos una agencia boutique de viajes de lujo: trato elegante y cercano, sin muchos emojis.',
  },
  piloPolicies: {
    title: 'Políticas',
    hint: 'Formas de pago, cuánto se aparta, cambios y cancelaciones.',
    placeholder: 'Ej. Se aparta con el 20%. Aceptamos transferencia, tarjeta y efectivo. Pagos en abonos quincenales. Cancelaciones con 30 días de anticipación…',
  },
  piloFaq: {
    title: 'Preguntas frecuentes',
    hint: 'Lo que siempre te preguntan y cómo lo contestas.',
    placeholder: 'Ej. Horario: lunes a viernes de 9 a 7 y sábados de 10 a 2. Estamos en Av. Central 123, Col. Centro. Los paquetes nacionales salen en autobús; los internacionales incluyen vuelo desde CDMX…',
  },
};

export const emptyPiloInstructions = (): PiloInstructions => ({ piloTone: '', piloPolicies: '', piloFaq: '' });

// ─── Etapas del resumen de Pilo ─────────────────────────────────────────────
// Cada agencia puede renombrarlas, reordenarlas, agregar o quitar. Pilo clasifica cada chat
// en una de ellas leyendo la descripcion ("cuando aplica").

export interface PiloStage {
  label: string;
  hint: string;
}

export const PILO_STAGES_MIN = 2;
export const PILO_STAGES_MAX = 10;
export const PILO_STAGE_LABEL_MAX = 40;
export const PILO_STAGE_HINT_MAX = 200;

export const DEFAULT_PILO_STAGES: PiloStage[] = [
  { label: 'Recién llegó', hint: 'Apenas escribió y todavía no dice qué busca.' },
  { label: 'Explorando', hint: 'Pregunta por destinos u opciones, pero aún sin datos para cotizar.' },
  { label: 'Listo para cotizar', hint: 'Ya dio destino, fechas y personas: se le puede cotizar.' },
  { label: 'Cotizado', hint: 'Ya se le envió precio, paquete o cotización.' },
  { label: 'Negociando', hint: 'Pide descuento, cambios de fechas, de hotel o lo está pensando.' },
  { label: 'Listo para apartar', hint: 'Quiere pagar, apartar o pide los datos para depositar.' },
];

/** Limpia lo que llega de la pantalla: sin vacios ni repetidos, dentro de los limites. Vacio = las estandar. */
export function cleanPiloStages(input: unknown): PiloStage[] {
  if (!Array.isArray(input)) return DEFAULT_PILO_STAGES;
  const seen = new Set<string>();
  const out: PiloStage[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const label = String((raw as { label?: unknown }).label ?? '').replace(/\s+/g, ' ').trim().slice(0, PILO_STAGE_LABEL_MAX);
    const hint = String((raw as { hint?: unknown }).hint ?? '').replace(/\s+/g, ' ').trim().slice(0, PILO_STAGE_HINT_MAX);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    out.push({ label, hint });
    if (out.length >= PILO_STAGES_MAX) break;
  }
  return out.length >= PILO_STAGES_MIN ? out : DEFAULT_PILO_STAGES;
}

// ─── Primer contacto: los datos que Pilo pide antes de dar precios ───────────
// De fabrica: lo basico para cotizar un viaje. Cada agencia puede cambiar la lista o apagarlo.

export const PILO_INTAKE_MAX = 10;
export const PILO_INTAKE_ITEM_MAX = 80;

export const DEFAULT_PILO_INTAKE: string[] = [
  'A dónde quieren viajar',
  'Fechas o mes del viaje y cuántos días',
  'Cuántas personas viajan',
  'Si van niños y de qué edades',
  'Desde qué ciudad salen',
];

/** Limpia la lista: sin vacios ni repetidos, dentro de los limites. null/invalida = la estandar. */
export function cleanPiloIntake(input: unknown): string[] {
  if (!Array.isArray(input)) return DEFAULT_PILO_INTAKE;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const item = String(raw ?? '').replace(/\s+/g, ' ').trim().replace(/^¿|\?$/g, '').trim().slice(0, PILO_INTAKE_ITEM_MAX);
    if (!item || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    out.push(item);
    if (out.length >= PILO_INTAKE_MAX) break;
  }
  return out.length ? out : DEFAULT_PILO_INTAKE;
}

export const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export const sameStages =(a: PiloStage[], b: PiloStage[]) => a.length === b.length && a.every((s, i) => s.label === b[i].label && s.hint === b[i].hint);
