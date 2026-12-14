import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { prisma } from '@/lib/prisma';
import { sanitizeTemplateItems, type TemplateItem } from '@/lib/package-template';

// Paquetes que se mandan por el chat. Salen de 3 lugares de NIIX:
//  · Plantillas (Cotizaciones > Plantillas): precio sugerido y servicios incluidos
//  · Destinos (Catalogo > Destinos): nombre, descripcion y hoteles
//  · Paquetes con salidas (catalogo anterior): foto, precio por salida
export type PackageKind = 'template' | 'destination' | 'package' | 'hotel';

/** Lo que necesita la tarjeta del hotel (la misma que se descarga en Hoteles) */
export interface HotelCardData {
  id: string;
  name: string;
  images: string[];
  webDescription: string | null;
  packagePrice: number | null;
  packageCurrency: string | null;
}

export interface ChatPackage {
  /** "template:<id>" | "destination:<id>" | "package:<id>" */
  ref: string;
  kind: PackageKind;
  name: string;
  /** Llave de la foto en el almacenamiento (solo JPG/PNG sirven en WhatsApp) */
  imageKey: string | null;
  fromPrice: number | null;
  nextDeparture: Date | null;
  /** Lineas de "Incluye" */
  includes: string[];
  text: string;
  /** Solo hoteles: datos para dibujar su tarjeta */
  hotel?: HotelCardData;
  /** Solo hoteles: destino, estrellas */
  subtitle?: string;
}

/** WhatsApp solo acepta JPG y PNG como imagen (webp es para stickers). */
export const CHAT_IMAGE = /\.(jpe?g|png)(\?|$)/i;
export const imageMime = (key: string) => (/\.png(\?|$)/i.test(key) ? 'image/png' : 'image/jpeg');

export function parseList(json: string): string[] {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()) : [];
  } catch {
    return [];
  }
}

const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Un servicio de la plantilla en una linea entendible para el cliente. */
function itemLine(it: TemplateItem, hotels: Map<string, string>): string | null {
  const desc = str(it.description);
  switch (str(it.type)) {
    case 'FLIGHT': {
      const route = [str(it.origin), str(it.flightDestination)].filter(Boolean).join(' → ');
      const airline = str(it.airline);
      return `✈️ Vuelo${route ? ` ${route}` : ''}${airline ? ` (${airline})` : ''}`;
    }
    case 'HOTEL': {
      const hotel = hotels.get(str(it.hotelId)) || desc;
      const nights = num(it.numNights);
      const plan = str(it.plan);
      return `🏨 ${hotel || 'Hospedaje'}${nights ? ` · ${nights} noche${nights === 1 ? '' : 's'}` : ''}${plan ? ` · ${plan}` : ''}`;
    }
    case 'TOUR':
      return `🗺️ ${str(it.tourName) || desc || 'Tour'}`;
    case 'TRANSFER':
      return `🚐 Traslado${desc ? ` ${desc}` : ''}`;
    default:
      return desc ? `• ${desc}` : null;
  }
}

function buildText(p: { name: string; description: string; fromPrice: number | null; priceLabel: string; departures: { departureDate: Date; returnDate: Date }[]; includes: string[] }): string {
  const lines: string[] = [`✈️ *${p.name}*`];
  const desc = p.description.trim();
  if (desc) lines.push('', short(desc, 280));
  if (p.fromPrice) lines.push('', `💰 ${p.priceLabel} *${money(p.fromPrice)}*`);
  if (p.departures.length) {
    lines.push('', '📅 Próximas salidas:');
    for (const d of p.departures) lines.push(`• ${format(d.departureDate, "d 'de' MMM", { locale: es })} al ${format(d.returnDate, "d 'de' MMM", { locale: es })}`);
  }
  if (p.includes.length) {
    lines.push('', '✅ Incluye:');
    for (const s of p.includes.slice(0, 10)) lines.push(s.startsWith('•') || /^\p{Extended_Pictographic}/u.test(s) ? s : `• ${s}`);
  }
  lines.push('', '¿Te aparto lugar? 😊');
  return lines.join('\n');
}

/**
 * Paquetes de la agencia listos para el chat. `ref` pide uno solo (para enviarlo).
 * canCatalog = permiso de Destinos (los destinos y paquetes con salidas son del catalogo).
 */
export async function chatPackages(tenantId: string, opts: { q?: string; ref?: string; canCatalog: boolean; canHotels?: boolean }): Promise<ChatPackage[]> {
  const q = opts.q?.trim();
  const name = q ? { contains: q, mode: 'insensitive' as const } : undefined;
  const [kind, id] = opts.ref?.split(':') ?? [];
  const want = (k: PackageKind) => !opts.ref || kind === k;
  const byId = opts.ref ? { id } : {};
  const now = new Date();

  const [templates, destinations, packages, hotelRows] = await Promise.all([
    want('template') ? prisma.packageTemplate.findMany({ where: { tenantId, ...byId, ...(name ? { name } : {}) }, orderBy: { updatedAt: 'desc' }, take: 40 }) : [],
    want('destination') && opts.canCatalog
      ? prisma.destination.findMany({
          where: { tenantId, ...byId, ...(name ? { name } : {}) },
          select: { id: true, name: true, description: true, hotels: { select: { name: true, plan: true }, take: 8 } },
          orderBy: { name: 'asc' },
          take: 60,
        })
      : [],
    want('package') && opts.canCatalog
      ? prisma.package.findMany({
          where: { tenantId, ...byId, ...(name ? { name } : {}) },
          select: { id: true, name: true, description: true, images: true, servicesIncluded: true, departures: { select: { departureDate: true, returnDate: true, priceAdult: true, availableSlots: true } } },
          orderBy: { updatedAt: 'desc' },
          take: 30,
        })
      : [],
    want('hotel') && opts.canHotels
      ? prisma.hotel.findMany({
          where: { tenantId, ...byId, ...(q ? { OR: [{ name }, { destination: { name } }] } : {}) },
          select: {
            id: true,
            name: true,
            stars: true,
            plan: true,
            roomType: true,
            includes: true,
            images: true,
            webDescription: true,
            packagePrice: true,
            packageCurrency: true,
            destination: { select: { name: true } },
          },
          orderBy: { updatedAt: 'desc' },
          take: 60,
        })
      : [],
  ]);

  // Nombres de hoteles usados en las plantillas (una sola consulta)
  const tplItems = new Map(templates.map((t) => [t.id, sanitizeTemplateItems(t.items)]));
  const hotelIds = [...new Set([...tplItems.values()].flat().map((it) => str(it.hotelId)).filter(Boolean))];
  const hotels = hotelIds.length ? new Map((await prisma.hotel.findMany({ where: { tenantId, id: { in: hotelIds } }, select: { id: true, name: true } })).map((h) => [h.id, h.name])) : new Map<string, string>();

  const out: ChatPackage[] = [];
  for (const t of templates) {
    const includes = (tplItems.get(t.id) ?? []).map((it) => itemLine(it, hotels)).filter((l): l is string => !!l);
    const fromPrice = t.totalPrice > 0 ? t.totalPrice : null;
    out.push({
      ref: `template:${t.id}`,
      kind: 'template',
      name: t.name,
      imageKey: null,
      fromPrice,
      nextDeparture: null,
      includes,
      text: buildText({ name: t.name, description: t.description ?? '', fromPrice, priceLabel: 'Precio:', departures: [], includes }),
    });
  }
  for (const d of destinations) {
    const includes = d.hotels.map((h) => `${h.name}${h.plan ? ` · ${h.plan}` : ''}`);
    out.push({
      ref: `destination:${d.id}`,
      kind: 'destination',
      name: d.name,
      imageKey: null,
      fromPrice: null,
      nextDeparture: null,
      includes,
      text: buildText({ name: d.name, description: d.description, fromPrice: null, priceLabel: '', departures: [], includes }).replace('✅ Incluye:', '🏨 Hoteles disponibles:'),
    });
  }
  for (const p of packages) {
    const next = p.departures.filter((x) => x.departureDate >= now && x.availableSlots > 0).sort((a, b) => a.departureDate.getTime() - b.departureDate.getTime());
    const prices = next.map((x) => x.priceAdult).filter((x) => x > 0);
    const fromPrice = prices.length ? Math.min(...prices) : null;
    const includes = parseList(p.servicesIncluded);
    out.push({
      ref: `package:${p.id}`,
      kind: 'package',
      name: p.name,
      imageKey: p.images.find((k) => CHAT_IMAGE.test(k)) ?? p.images[0] ?? null,
      fromPrice,
      nextDeparture: next[0]?.departureDate ?? null,
      includes,
      text: buildText({ name: p.name, description: p.description, fromPrice, priceLabel: 'Desde', departures: next.slice(0, 3), includes }).replace(/💰 Desde (\*[^*]+\*)/, '💰 Desde $1 por persona'),
    });
  }
  for (const h of hotelRows) {
    const stars = h.stars > 0 ? '⭐'.repeat(Math.min(h.stars, 5)) : '';
    const lines: string[] = [`🏨 *${h.name}*${stars ? ` ${stars}` : ''}`, `📍 ${h.destination.name}`];
    if (h.plan) lines.push(`🍽️ ${h.plan}`);
    if (h.roomType) lines.push(`🛏️ ${h.roomType}`);
    if (h.includes.length) {
      lines.push('', '✅ Incluye:');
      for (const i of h.includes.slice(0, 8)) lines.push(`• ${i}`);
    }
    if (h.packagePrice) lines.push('', `💰 Desde *${money(h.packagePrice)} ${h.packageCurrency ?? 'MXN'}*`);
    lines.push('', '¿Te cotizo fechas? 😊');
    out.push({
      ref: `hotel:${h.id}`,
      kind: 'hotel',
      name: h.name,
      imageKey: h.images[0] ?? null,
      fromPrice: h.packagePrice ?? null,
      nextDeparture: null,
      includes: h.includes,
      text: lines.join('\n'),
      subtitle: [h.destination.name, stars].filter(Boolean).join(' · '),
      hotel: { id: h.id, name: h.name, images: h.images, webDescription: h.webDescription, packagePrice: h.packagePrice, packageCurrency: h.packageCurrency },
    });
  }
  return out;
}
