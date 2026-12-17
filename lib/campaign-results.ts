// Tablero de resultados de campañas: calculos puros (servidor y pruebas).
// Ventas = compras atribuidas a la campaña (hasta 30 dias despues de recibirla).
// Costo = estimado de lo que Meta cobra por mensaje de marketing entregado.
import { META_MARKETING_MXN, type CampaignStats } from './campaigns-shared';

export const RESULT_RANGES = { '30': 30, '90': 90, '365': 365, all: null } as const;
export type ResultRange = keyof typeof RESULT_RANGES;
export const RESULT_KINDS = ['all', 'manual', 'auto'] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

/** Minimo de mensajes para comparar plantillas (con menos, el % engaña). */
export const MIN_SENT_TO_COMPARE = 50;

export interface CampaignResultInput {
  id: string;
  name: string;
  /** Mes de Mexico en que salio: '2026-12' */
  month: string;
  startedAt: string | null;
  templateId: string;
  templateName: string;
  automationId: string | null;
  automationName: string | null;
  stats: CampaignStats;
  optedOut: number;
  salesCount: number;
  salesAmount: number;
}

export interface ResultTotals {
  campaigns: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  optedOut: number;
  sales: number;
  amount: number;
  /** Costo estimado de Meta (MXN) */
  cost: number;
  /** Vendido / costo (null si no hubo costo) */
  roi: number | null;
  /** Costo por venta (null si no hubo ventas) */
  costPerSale: number | null;
  /** % (0-100) */
  readRate: number;
  replyRate: number;
  conversion: number;
}

export interface GroupResult extends ResultTotals {
  key: string;
  name: string;
}

export interface CampaignRow extends ResultTotals {
  id: string;
  name: string;
  startedAt: string | null;
  automatic: boolean;
}

export interface CampaignResults {
  range: ResultRange;
  kind: ResultKind;
  costPerMessage: number;
  totals: ResultTotals;
  funnel: { key: 'sent' | 'delivered' | 'read' | 'replied' | 'sales'; label: string; value: number; pct: number }[];
  campaigns: CampaignRow[];
  templates: GroupResult[];
  automations: GroupResult[];
  months: { month: string; sent: number; sales: number; amount: number }[];
  /** Frases cortas con lo mas importante */
  insights: string[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function estimatedCost(delivered: number, rate = META_MARKETING_MXN) {
  return round2(delivered * rate);
}

/** Totales y tasas de un grupo de campañas. */
export function totalsOf(rows: CampaignResultInput[], rate = META_MARKETING_MXN): ResultTotals {
  const sum = (f: (r: CampaignResultInput) => number) => rows.reduce((s, r) => s + f(r), 0);
  const sent = sum((r) => r.stats.sent);
  const delivered = sum((r) => r.stats.delivered);
  const read = sum((r) => r.stats.read);
  const replied = sum((r) => r.stats.replied);
  const sales = sum((r) => r.salesCount);
  const amount = round2(sum((r) => r.salesAmount));
  const cost = estimatedCost(delivered, rate);
  return {
    campaigns: rows.length,
    sent,
    delivered,
    read,
    replied,
    optedOut: sum((r) => r.optedOut),
    sales,
    amount,
    cost,
    roi: cost > 0 ? Math.round((amount / cost) * 10) / 10 : null,
    costPerSale: sales > 0 ? round2(cost / sales) : null,
    readRate: pct(read, delivered),
    replyRate: pct(replied, sent),
    conversion: pct(sales, sent),
  };
}

function groupBy(rows: CampaignResultInput[], key: (r: CampaignResultInput) => string | null, name: (r: CampaignResultInput) => string, rate: number): GroupResult[] {
  const map = new Map<string, CampaignResultInput[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map.entries()]
    .map(([k, list]) => ({ key: k, name: name(list[0]), ...totalsOf(list, rate) }))
    .sort((a, b) => b.amount - a.amount || b.conversion - a.conversion || b.sent - a.sent);
}

const fmtMoney = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;

/** Lo mas importante en frases cortas (solo si hay datos suficientes). */
export function buildInsights(totals: ResultTotals, templates: GroupResult[], campaigns: CampaignRow[]): string[] {
  const out: string[] = [];
  if (totals.sent === 0) return out;
  if (totals.roi !== null && totals.sales > 0) {
    out.push(`Por cada $1 que te costaron los mensajes, vendiste ${fmtMoney(totals.roi)}.`);
  }
  const comparable = templates.filter((t) => t.sent >= MIN_SENT_TO_COMPARE);
  if (comparable.length >= 2) {
    const best = [...comparable].sort((a, b) => b.conversion - a.conversion || b.replyRate - a.replyRate)[0];
    const avg = totals.conversion;
    if (best.conversion > 0 && avg > 0 && best.conversion >= avg * 1.2) {
      out.push(`La plantilla «${best.name}» convierte ${(best.conversion / avg).toFixed(1)}× más que el promedio: úsala más.`);
    } else if (best.replyRate > totals.replyRate * 1.2 && best.replyRate > 0) {
      out.push(`La plantilla «${best.name}» es la que más respuestas genera (${best.replyRate}%).`);
    }
  }
  const top = campaigns.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount)[0];
  if (top) out.push(`Tu mejor campaña fue «${top.name}» con ${fmtMoney(top.amount)} vendidos.`);
  if (totals.sent >= 200 && pct(totals.optedOut, totals.sent) >= 2) {
    out.push(`${pct(totals.optedOut, totals.sent)}% pidió no recibir más promociones: manda menos seguido o a un público más afín.`);
  }
  if (totals.sales === 0 && totals.sent >= 100) {
    out.push('Aún no hay ventas atribuidas: revisa que los vendedores registren las ventas con el cliente correcto.');
  }
  return out.slice(0, 4);
}

export function campaignResults(rows: CampaignResultInput[], range: ResultRange, kind: ResultKind, rate = META_MARKETING_MXN): CampaignResults {
  const filtered = rows.filter((r) => (kind === 'all' ? true : kind === 'auto' ? !!r.automationId : !r.automationId));
  const totals = totalsOf(filtered, rate);
  const campaigns: CampaignRow[] = filtered
    .map((r) => ({ id: r.id, name: r.name, startedAt: r.startedAt, automatic: !!r.automationId, ...totalsOf([r], rate) }))
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
  const templates = groupBy(filtered, (r) => r.templateId, (r) => r.templateName, rate);
  const automations = groupBy(filtered, (r) => r.automationId, (r) => r.automationName ?? 'Automática', rate);

  const monthMap = new Map<string, { sent: number; sales: number; amount: number }>();
  for (const r of filtered) {
    const m = monthMap.get(r.month) ?? { sent: 0, sales: 0, amount: 0 };
    m.sent += r.stats.sent;
    m.sales += r.salesCount;
    m.amount = round2(m.amount + r.salesAmount);
    monthMap.set(r.month, m);
  }
  const months = [...monthMap.entries()].map(([month, v]) => ({ month, ...v })).sort((a, b) => a.month.localeCompare(b.month));

  const funnel = [
    { key: 'sent' as const, label: 'Enviados', value: totals.sent },
    { key: 'delivered' as const, label: 'Entregados', value: totals.delivered },
    { key: 'read' as const, label: 'Leídos', value: totals.read },
    { key: 'replied' as const, label: 'Respondieron', value: totals.replied },
    { key: 'sales' as const, label: 'Compraron', value: totals.sales },
  ].map((f) => ({ ...f, pct: pct(f.value, totals.sent) }));

  return {
    range,
    kind,
    costPerMessage: rate,
    totals,
    funnel,
    campaigns,
    templates,
    automations,
    months,
    insights: buildInsights(totals, templates, campaigns),
  };
}
