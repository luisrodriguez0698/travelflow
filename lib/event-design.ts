import { z } from 'zod';

// Diseño propio de una invitacion: tema (colores, letra, fondo) + bloques que la
// agencia ordena arrastrando. Sin dependencias de servidor (lo usan el editor,
// la pagina publica y la API para validar).

export const FONTS = {
  sans: { label: 'Moderna', css: 'ui-sans-serif, system-ui, "Segoe UI", Helvetica, Arial, sans-serif' },
  serif: { label: 'Elegante', css: 'Georgia, "Times New Roman", "Playfair Display", serif' },
  display: { label: 'Impacto', css: '"Trebuchet MS", "Arial Black", Impact, sans-serif' },
  script: { label: 'Manuscrita', css: '"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive' },
} as const;
export type FontKey = keyof typeof FONTS;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color no válido');
// Solo imagenes por https (las que sube la agencia quedan en su almacenamiento)
const imageUrl = z.string().max(600).regex(/^https:\/\/[^\s"'<>]+$/, 'Imagen no válida');
const optionalImage = z.union([imageUrl, z.literal('')]).optional();
const shortText = (max: number) => z.string().max(max);

export const themeSchema = z.object({
  background: hex,
  surface: hex,
  text: hex,
  accent: hex,
  font: z.enum(['sans', 'serif', 'display', 'script']),
  bgImage: optionalImage,
  rounded: z.boolean(),
});
export type DesignTheme = z.infer<typeof themeSchema>;

const id = z.string().min(1).max(40);

export const blockSchema = z.discriminatedUnion('type', [
  z.object({ id, type: z.literal('cover'), image: optionalImage, title: shortText(120), subtitle: shortText(200), overlay: z.number().min(0).max(85) }),
  z.object({ id, type: z.literal('text'), text: shortText(2000), align: z.enum(['left', 'center']), size: z.enum(['sm', 'md', 'lg']) }),
  z.object({ id, type: z.literal('details') }),
  z.object({ id, type: z.literal('countdown'), label: shortText(80) }),
  z.object({ id, type: z.literal('image'), image: optionalImage, caption: shortText(160) }),
  z.object({
    id,
    type: z.literal('schedule'),
    title: shortText(80),
    items: z.array(z.object({ time: shortText(20), label: shortText(120) })).max(20),
  }),
  z.object({ id, type: z.literal('map') }),
  z.object({ id, type: z.literal('dresscode') }),
  z.object({ id, type: z.literal('rsvp'), title: shortText(80) }),
  z.object({ id, type: z.literal('button'), label: shortText(60), url: z.union([z.string().max(600).regex(/^https:\/\/[^\s"'<>]+$/), z.literal('')]) }),
  z.object({ id, type: z.literal('spacer'), size: z.enum(['sm', 'md', 'lg']) }),
  z.object({ id, type: z.literal('divider') }),
]);
export type DesignBlock = z.infer<typeof blockSchema>;
export type BlockType = DesignBlock['type'];

export const designSchema = z
  .object({ theme: themeSchema, blocks: z.array(blockSchema).min(1).max(30) })
  .refine((d) => d.blocks.filter((b) => b.type === 'rsvp').length === 1, { message: 'La invitación debe tener un bloque de confirmación' });
export type EventDesign = z.infer<typeof designSchema>;

export const BLOCK_INFO: Record<BlockType, { label: string; hint: string }> = {
  cover: { label: 'Portada', hint: 'Foto grande con el título' },
  text: { label: 'Texto', hint: 'Un mensaje para tus invitados' },
  details: { label: 'Fecha y lugar', hint: 'Se llena solo con los datos del evento' },
  countdown: { label: 'Cuenta regresiva', hint: 'Días, horas y minutos para el evento' },
  image: { label: 'Imagen', hint: 'Una foto con su pie' },
  schedule: { label: 'Programa', hint: 'Horario de actividades' },
  map: { label: 'Cómo llegar', hint: 'Botones de Google Maps y Apple Maps' },
  dresscode: { label: 'Código de vestimenta', hint: 'Sale del evento' },
  rsvp: { label: 'Confirmación y pase QR', hint: 'Obligatorio: aquí confirman y reciben su QR' },
  button: { label: 'Botón', hint: 'Un link (formulario, regalos, playlist…)' },
  spacer: { label: 'Espacio', hint: 'Aire entre bloques' },
  divider: { label: 'Línea', hint: 'Separador' },
};

/** Bloque nuevo con valores de ejemplo. */
export function newBlock(type: BlockType): DesignBlock {
  const bid = `${type}-${Math.random().toString(36).slice(2, 9)}`;
  switch (type) {
    case 'cover':
      return { id: bid, type, image: '', title: 'Estás invitado', subtitle: 'Acompáñanos a celebrar', overlay: 35 };
    case 'text':
      return { id: bid, type, text: 'Escribe aquí tu mensaje.', align: 'center', size: 'md' };
    case 'countdown':
      return { id: bid, type, label: 'Faltan' };
    case 'image':
      return { id: bid, type, image: '', caption: '' };
    case 'schedule':
      return { id: bid, type, title: 'Programa', items: [{ time: '19:00', label: 'Recepción' }, { time: '20:00', label: 'Cena' }] };
    case 'rsvp':
      return { id: bid, type, title: '¿Nos acompañas?' };
    case 'button':
      return { id: bid, type, label: 'Ver más', url: '' };
    case 'spacer':
      return { id: bid, type, size: 'md' };
    default:
      return { id: bid, type } as DesignBlock;
  }
}

export interface DesignPreset {
  key: string;
  label: string;
  design: EventDesign;
}

const preset = (theme: DesignTheme, blocks: BlockType[], tweak?: (b: DesignBlock) => DesignBlock): EventDesign => ({
  theme,
  blocks: blocks.map((t) => (tweak ? tweak(newBlock(t)) : newBlock(t))),
});

/** Plantillas para empezar (despues se cambia todo). */
export const DESIGN_PRESETS: DesignPreset[] = [
  {
    key: 'elegante',
    label: 'Elegante',
    design: preset(
      { background: '#0f172a', surface: '#1e293b', text: '#f8fafc', accent: '#d4af37', font: 'serif', bgImage: '', rounded: true },
      ['cover', 'text', 'details', 'countdown', 'schedule', 'map', 'dresscode', 'rsvp']
    ),
  },
  {
    key: 'fiesta',
    label: 'Fiesta',
    design: preset(
      { background: '#fdf2f8', surface: '#ffffff', text: '#3b0764', accent: '#db2777', font: 'display', bgImage: '', rounded: true },
      ['cover', 'countdown', 'text', 'details', 'map', 'rsvp', 'button'],
      (b) => (b.type === 'cover' ? { ...b, title: '¡Vamos a celebrar!', subtitle: 'Te esperamos' } : b)
    ),
  },
  {
    key: 'minimal',
    label: 'Minimal',
    design: preset(
      { background: '#ffffff', surface: '#f8fafc', text: '#0f172a', accent: '#0ea5e9', font: 'sans', bgImage: '', rounded: false },
      ['text', 'details', 'divider', 'map', 'rsvp'],
      (b) => (b.type === 'text' ? { ...b, size: 'lg' as const, text: 'Te invitamos' } : b)
    ),
  },
  {
    key: 'tropical',
    label: 'Tropical',
    design: preset(
      { background: '#ecfeff', surface: '#ffffff', text: '#134e4a', accent: '#14b8a6', font: 'script', bgImage: '', rounded: true },
      ['cover', 'text', 'details', 'image', 'schedule', 'map', 'rsvp']
    ),
  },
];

/** Diseño con el que empieza toda agencia (el pase de abordar es exclusivo). */
export function defaultDesign(): EventDesign {
  return DESIGN_PRESETS[0].design;
}

/** Diseño guardado valido, o null. */
export function parseDesign(raw: unknown): EventDesign | null {
  const r = designSchema.safeParse(raw);
  return r.success ? r.data : null;
}
