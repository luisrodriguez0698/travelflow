// Tipo de cambio oficial de Banxico (SIE API, gratis con token: BANXICO_TOKEN).
// USD = FIX (SF43718), EUR = SF46410. Se guarda en memoria 3 horas.

export interface FxQuote {
  rate: number;
  /** Fecha de publicacion en formato YYYY-MM-DD */
  date: string;
}

const SERIES = { USD: 'SF43718', EUR: 'SF46410' } as const;
export type BanxicoCurrency = keyof typeof SERIES;

const TTL = 3 * 60 * 60 * 1000;
let cache: { at: number; data: Partial<Record<BanxicoCurrency, FxQuote>> } | null = null;

/** "10/12/2026" -> "2026-12-10" */
function isoDate(d: string): string {
  const [dd, mm, yyyy] = d.split('/');
  return yyyy && mm && dd ? `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}` : d;
}

/** Tipos de cambio del dia; {} si no hay token o Banxico no responde. Nunca lanza error. */
export async function banxicoRates(): Promise<Partial<Record<BanxicoCurrency, FxQuote>>> {
  const token = process.env.BANXICO_TOKEN;
  if (!token) return {};
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  try {
    const ids = Object.values(SERIES).join(',');
    const res = await fetch(`https://www.banxico.org.mx/SieAPIRest/service/v1/series/${ids}/datos/oportuno`, {
      headers: { 'Bmx-Token': token, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Banxico ${res.status}`);
    const json = (await res.json()) as { bmx?: { series?: { idSerie: string; datos?: { fecha: string; dato: string }[] }[] } };
    const data: Partial<Record<BanxicoCurrency, FxQuote>> = {};
    for (const s of json.bmx?.series ?? []) {
      const cur = (Object.keys(SERIES) as BanxicoCurrency[]).find((c) => SERIES[c] === s.idSerie);
      const last = s.datos?.[s.datos.length - 1];
      const rate = last ? parseFloat(last.dato.replace(/,/g, '')) : NaN;
      if (cur && last && Number.isFinite(rate) && rate > 0) data[cur] = { rate, date: isoDate(last.fecha) };
    }
    cache = { at: Date.now(), data };
    return data;
  } catch (error) {
    console.error('Banxico rates failed:', error);
    // Si falla, se sigue usando el ultimo valor conocido
    return cache?.data ?? {};
  }
}
