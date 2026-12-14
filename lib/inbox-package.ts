import { format } from 'date-fns';
import { es } from 'date-fns/locale';

// Paquete listo para mandarse por el chat: foto + texto con lo esencial.

export interface PackageForChat {
  name: string;
  description: string;
  images: string[];
  servicesIncluded: string;
  departures: { departureDate: Date; returnDate: Date; priceAdult: number; priceChild: number; availableSlots: number }[];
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

/** Salidas que aun no pasan y tienen lugares. */
export function upcoming(pkg: PackageForChat, now = new Date()) {
  return pkg.departures.filter((d) => d.departureDate >= now && d.availableSlots > 0).sort((a, b) => a.departureDate.getTime() - b.departureDate.getTime());
}

export function fromPrice(pkg: PackageForChat): number | null {
  const prices = upcoming(pkg).map((d) => d.priceAdult).filter((p) => p > 0);
  return prices.length ? Math.min(...prices) : null;
}

/** Texto que acompaña la foto. Corto y facil de leer en el celular. */
export function packageText(pkg: PackageForChat): string {
  const lines: string[] = [`✈️ *${pkg.name}*`];
  const desc = pkg.description.trim();
  if (desc) lines.push('', desc.length > 280 ? `${desc.slice(0, 277).trimEnd()}…` : desc);
  const price = fromPrice(pkg);
  if (price) lines.push('', `💰 Desde *${money(price)}* por persona`);
  const next = upcoming(pkg).slice(0, 3);
  if (next.length) {
    lines.push('', '📅 Próximas salidas:');
    for (const d of next) lines.push(`• ${format(d.departureDate, "d 'de' MMM", { locale: es })} al ${format(d.returnDate, "d 'de' MMM", { locale: es })}`);
  }
  const inc = parseList(pkg.servicesIncluded).slice(0, 8);
  if (inc.length) {
    lines.push('', '✅ Incluye:');
    for (const s of inc) lines.push(`• ${s}`);
  }
  lines.push('', '¿Te aparto lugar? 😊');
  return lines.join('\n');
}
