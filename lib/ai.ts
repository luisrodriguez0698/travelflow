// Pilo IA: la unica puerta del sistema hacia Claude (Anthropic).
// - La llave vive SOLO en el servidor (env ANTHROPIC_API_KEY); nunca llega al navegador.
// - Solo para agencias cuyo plan incluye 'ia' (o se la regalaron en /admin).
// - Cada uso cuenta para el limite mensual del plan (Plan.maxAiRequests) y queda en AiUsage.
// Si mañana se cambia de proveedor o de modelo, se cambia aqui.

import Anthropic from '@anthropic-ai/sdk';
import { prisma } from './prisma';
import { AI_PLAN_ITEM, aiLimit, planModules } from './plans';
import { monthStartMx } from './inbox-shared';

/** Rapido y barato: sugerencias, resumenes, etiquetas. */
export const AI_MODEL_FAST = 'claude-haiku-5-5';

/** HELP = ayuda del sistema (Pilo Ayuda): la paga la plataforma, NO cuenta para el limite de la agencia */
export type AiKind = 'SUGGEST_REPLY' | 'SUMMARY' | 'HELP' | 'CAMPAIGN_DRAFT';
export const PLATFORM_KINDS: AiKind[] = ['HELP'];

export class AiError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'AiError';
  }
}

export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!aiConfigured()) throw new AiError('Pilo IA aún no está configurado en el servidor.', 503);
  // Lee ANTHROPIC_API_KEY del entorno. 2 reintentos automaticos ante 429/5xx.
  client ??= new Anthropic({ timeout: 45_000, maxRetries: 2 });
  return client;
}

// ─── ¿La agencia tiene Pilo IA? ─────────────────────────────────────────────
// Mas estricto que otras funciones: una agencia sin plan NO la tiene (cada uso cuesta).
const planCache = new Map<string, { at: number; on: boolean; limit: number | null }>();
async function aiPlan(tenantId: string): Promise<{ on: boolean; limit: number | null }> {
  const hit = planCache.get(tenantId);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
    select: { extraModules: true, extraAiPacks: true, plan: { select: { modules: true, maxAiRequests: true } } },
  });
  const modules = sub?.plan ? planModules(sub) : null;
  const value = { on: !!modules?.includes(AI_PLAN_ITEM), limit: sub ? aiLimit(sub) : null };
  planCache.set(tenantId, { at: Date.now(), ...value });
  return value;
}
export const forgetAiPlan = (tenantId?: string) => (tenantId ? planCache.delete(tenantId) : planCache.clear());

export interface AiStatus {
  /** Viene en su plan */
  included: boolean;
  /** Viene en su plan y el servidor tiene la llave */
  enabled: boolean;
  used: number;
  /** null = sin limite */
  limit: number | null;
  resetsAt: string;
}

export async function aiStatus(tenantId: string, now = new Date()): Promise<AiStatus> {
  const start = monthStartMx(now);
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const plan = await aiPlan(tenantId);
  const used = plan.on ? await prisma.aiUsage.count({ where: { tenantId, ok: true, kind: { notIn: PLATFORM_KINDS }, createdAt: { gte: start } } }) : 0;
  return { included: plan.on, enabled: plan.on && aiConfigured(), used, limit: plan.limit, resetsAt: next.toISOString() };
}

// Precio de Anthropic en USD por millon de tokens (entrada / salida). Solo para estimar el costo.
const PRICE_PER_MTOK: Record<string, { in: number; out: number }> = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
};

// Cache de prompts: escribir cuesta 1.25x la entrada normal (cache de 5 min); leer cuesta
// una fraccion que depende del modelo. VERIFICA estos valores en anthropic.com/pricing.
const CACHE_WRITE_FACTOR = 1.25;
const CACHE_READ_FACTOR = 0.1;

export interface UsageTokens {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Costo estimado (USD) de unos tokens. inputTokens incluye la parte de cache. */
export function usageCostUsd(u: UsageTokens): number {
  const p = PRICE_PER_MTOK[u.model] ?? PRICE_PER_MTOK[AI_MODEL_FAST];
  const plain = Math.max(0, u.inputTokens - u.cacheReadTokens - u.cacheWriteTokens);
  const input = plain + u.cacheWriteTokens * CACHE_WRITE_FACTOR + u.cacheReadTokens * CACHE_READ_FACTOR;
  return (input * p.in + u.outputTokens * p.out) / 1_000_000;
}

/** Costo aproximado (USD) de la IA de una agencia este mes (Pilo IA + Ayuda): para ver si su plan es rentable. */
export async function aiMonthCostUsd(tenantId: string, now = new Date()): Promise<number> {
  const rows = await prisma.aiUsage.groupBy({
    by: ['model'],
    where: { tenantId, createdAt: { gte: monthStartMx(now) } },
    _sum: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true },
  });
  return rows.reduce(
    (total, r) =>
      total +
      usageCostUsd({
        model: r.model,
        inputTokens: r._sum.inputTokens ?? 0,
        outputTokens: r._sum.outputTokens ?? 0,
        cacheReadTokens: r._sum.cacheReadTokens ?? 0,
        cacheWriteTokens: r._sum.cacheWriteTokens ?? 0,
      }),
    0
  );
}

export interface AiUsageRow {
  tenantId: string;
  /** Pilo IA de la agencia (cuenta para su limite) */
  agencyRequests: number;
  agencyCostUsd: number;
  /** Pilo Ayuda (la paga la plataforma) */
  helpRequests: number;
  helpCostUsd: number;
  totalCostUsd: number;
}

/** Uso y costo de IA por agencia en un rango: para el panel de la plataforma. */
export async function aiUsageReport(from: Date, to: Date): Promise<AiUsageRow[]> {
  const rows = await prisma.aiUsage.groupBy({
    by: ['tenantId', 'kind', 'model'],
    where: { createdAt: { gte: from, lt: to } },
    _sum: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true },
    _count: { _all: true },
  });
  const byTenant = new Map<string, AiUsageRow>();
  for (const r of rows) {
    const row = byTenant.get(r.tenantId) ?? { tenantId: r.tenantId, agencyRequests: 0, agencyCostUsd: 0, helpRequests: 0, helpCostUsd: 0, totalCostUsd: 0 };
    const cost = usageCostUsd({
      model: r.model,
      inputTokens: r._sum.inputTokens ?? 0,
      outputTokens: r._sum.outputTokens ?? 0,
      cacheReadTokens: r._sum.cacheReadTokens ?? 0,
      cacheWriteTokens: r._sum.cacheWriteTokens ?? 0,
    });
    if ((PLATFORM_KINDS as string[]).includes(r.kind)) {
      row.helpRequests += r._count._all;
      row.helpCostUsd += cost;
    } else {
      row.agencyRequests += r._count._all;
      row.agencyCostUsd += cost;
    }
    row.totalCostUsd += cost;
    byTenant.set(r.tenantId, row);
  }
  return [...byTenant.values()].sort((a, b) => b.totalCostUsd - a.totalCostUsd);
}

/** Costo por dia (USD) en un rango, separado en agencia / plataforma. */
export async function aiDailyCost(from: Date, to: Date): Promise<{ day: string; agency: number; help: number }[]> {
  const rows = await prisma.aiUsage.findMany({
    where: { createdAt: { gte: from, lt: to } },
    select: { createdAt: true, kind: true, model: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true },
  });
  const days = new Map<string, { agency: number; help: number }>();
  for (const r of rows) {
    // Dia en hora de Mexico
    const day = new Date(r.createdAt.getTime() - 6 * 3600_000).toISOString().slice(0, 10);
    const d = days.get(day) ?? { agency: 0, help: 0 };
    const cost = usageCostUsd(r);
    if ((PLATFORM_KINDS as string[]).includes(r.kind)) d.help += cost;
    else d.agency += cost;
    days.set(day, d);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }));
}

/** Lanza AiError si la agencia no puede usar Pilo IA ahora mismo. */
export async function assertAiAvailable(tenantId: string): Promise<AiStatus> {
  const status = await aiStatus(tenantId);
  if (!status.included) throw new AiError('Pilo IA no viene en tu plan. Mejora tu plan para activarlo.', 403);
  if (!status.enabled) throw new AiError('Pilo IA aún no está configurado en el servidor.', 503);
  if (status.limit != null && status.used >= status.limit) {
    throw new AiError(`Ya usaste los ${status.limit} usos de Pilo IA de este mes. Se reinicia el día 1, o pide más usos en Mi cuenta.`, 429);
  }
  return status;
}

// ─── Llamar a Claude ────────────────────────────────────────────────────────

export interface AskInput {
  tenantId: string;
  userId: string | null;
  kind: AiKind;
  conversationId?: string | null;
  /** Instrucciones fijas (se cachean): no meter fechas ni datos que cambien en cada llamada. */
  system: string;
  /** Contexto que cambia (catalogo, chat...). */
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
  model?: string;
  /** Respuesta en JSON con esta forma (salida estructurada: Claude no se puede salir del formato). */
  jsonSchema?: Record<string, unknown>;
}

export async function askClaude(input: AskInput): Promise<string> {
  const model = input.model ?? AI_MODEL_FAST;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let ok = false;
  try {
    const response = await anthropic().messages.create({
      model,
      max_tokens: input.maxTokens ?? 2000,
      system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
      output_config: {
        effort: input.effort ?? 'low',
        ...(input.jsonSchema ? { format: { type: 'json_schema' as const, schema: input.jsonSchema } } : {}),
      },
      messages: input.messages,
    });
    if (response.stop_reason === 'max_tokens' && input.jsonSchema) throw new AiError('Pilo no alcanzó a terminar. Intenta de nuevo.', 422);
    inputTokens = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    outputTokens = response.usage.output_tokens;
    cacheReadTokens = response.usage.cache_read_input_tokens ?? 0;
    cacheWriteTokens = response.usage.cache_creation_input_tokens ?? 0;
    if (response.stop_reason === 'refusal') throw new AiError('Pilo prefirió no responder a este chat. Escríbelo tú.', 422);
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (!text) throw new AiError('Pilo no encontró qué sugerir. Intenta de nuevo.', 422);
    ok = true;
    return text;
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      console.error('Pilo IA: llave de Anthropic invalida o sin permiso', error.status);
      throw new AiError('Pilo IA no está disponible por ahora (configuración del servidor).', 503);
    }
    if (error instanceof Anthropic.RateLimitError) throw new AiError('Pilo está atendiendo muchas solicitudes. Intenta en unos segundos.', 429);
    if (error instanceof Anthropic.BadRequestError) {
      // p. ej. sin saldo en la cuenta de Anthropic
      console.error('Pilo IA: peticion rechazada', error.message);
      throw new AiError('Pilo IA no está disponible por ahora.', 503);
    }
    if (error instanceof Anthropic.APIError) {
      console.error('Pilo IA: error de Anthropic', error.status, error.message);
      throw new AiError('Pilo IA tuvo un problema. Intenta de nuevo.', 502);
    }
    console.error('Pilo IA: fallo inesperado', error);
    throw new AiError('Pilo IA tuvo un problema. Intenta de nuevo.', 502);
  } finally {
    // Siempre se registra (si se cobraron tokens): sirve para saber el costo real por agencia
    if (inputTokens || outputTokens || ok) {
      await prisma.aiUsage
        .create({ data: { tenantId: input.tenantId, userId: input.userId, kind: input.kind, conversationId: input.conversationId ?? null, model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, ok } })
        .catch((e) => console.error('Pilo IA: no se pudo registrar el uso', e));
    }
  }
}
