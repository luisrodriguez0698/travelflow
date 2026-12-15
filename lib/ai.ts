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

export type AiKind = 'SUGGEST_REPLY' | 'SUMMARY';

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
  const used = plan.on ? await prisma.aiUsage.count({ where: { tenantId, ok: true, createdAt: { gte: start } } }) : 0;
  return { included: plan.on, enabled: plan.on && aiConfigured(), used, limit: plan.limit, resetsAt: next.toISOString() };
}

// Precio de Anthropic en USD por millon de tokens (entrada / salida). Solo para estimar el costo.
const PRICE_PER_MTOK: Record<string, { in: number; out: number }> = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
};

/** Costo aproximado (USD) de Pilo IA de una agencia este mes: para ver si su plan es rentable. */
export async function aiMonthCostUsd(tenantId: string, now = new Date()): Promise<number> {
  const rows = await prisma.aiUsage.groupBy({
    by: ['model'],
    where: { tenantId, createdAt: { gte: monthStartMx(now) } },
    _sum: { inputTokens: true, outputTokens: true },
  });
  return rows.reduce((total, r) => {
    const p = PRICE_PER_MTOK[r.model] ?? PRICE_PER_MTOK[AI_MODEL_FAST];
    return total + ((r._sum.inputTokens ?? 0) * p.in + (r._sum.outputTokens ?? 0) * p.out) / 1_000_000;
  }, 0);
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
        .create({ data: { tenantId: input.tenantId, userId: input.userId, kind: input.kind, conversationId: input.conversationId ?? null, model, inputTokens, outputTokens, ok } })
        .catch((e) => console.error('Pilo IA: no se pudo registrar el uso', e));
    }
  }
}
