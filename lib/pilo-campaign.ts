// Pilo redacta plantillas de campaña: la persona describe la promo y Pilo propone el
// texto. Siempre lo revisa y envia una persona (nunca sale solo), y habla como la agencia.

import { z } from 'zod';
import { AiError, askClaude } from './ai';
import { templateBodyError } from './campaigns-shared';

const SYSTEM = `Eres redactor de mensajes de WhatsApp para agencias de viajes en México.
Escribe una plantilla de WhatsApp que la agencia enviará a sus clientes. Meta la revisará antes de aprobarla.

Reglas:
- Español de México, cálido y claro, como lo escribiría la agencia (en primera persona del plural: "tenemos", "te esperamos"). Nunca digas que eres un bot o una IA, ni menciones a "Pilo".
- Usa variables solo con esta forma exacta: {{nombre}} (primer nombre del cliente), {{destino}} (destino de interés) y {{agencia}} (nombre de la agencia). No inventes otras variables.
- El mensaje NO puede empezar ni terminar con una variable. Empieza con un saludo, por ejemplo "¡Hola {{nombre}}! 👋".
- No inventes precios, fechas, descuentos, vigencias ni condiciones: usa solo los que vengan en la descripción. Si no vienen, invita a preguntar por ellos.
- Máximo 550 caracteres en el cuerpo, párrafos cortos, 1 a 3 emojis.
- Termina con una invitación a responder (por ejemplo "Responde *Me interesa* y te mandamos los detalles").
- Título opcional de máximo 60 caracteres, sin variables ni emojis.
- Pie opcional de máximo 60 caracteres (para promociones: "Responde BAJA si no quieres recibir promociones").
- "title" es un nombre corto interno para la plantilla (máximo 40 caracteres).`;

const outSchema = z.object({
  title: z.string().max(60),
  headerText: z.string().max(60),
  body: z.string().min(10).max(1024),
  footer: z.string().max(60),
});
export type PiloTemplateDraft = z.infer<typeof outSchema>;

const jsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'headerText', 'body', 'footer'],
  properties: {
    title: { type: 'string', description: 'Nombre interno corto' },
    headerText: { type: 'string', description: 'Título opcional (vacío si no lleva)' },
    body: { type: 'string', description: 'Cuerpo del mensaje con {{nombre}}, {{destino}} o {{agencia}}' },
    footer: { type: 'string', description: 'Pie opcional (vacío si no lleva)' },
  },
} as const;

export async function draftCampaignTemplate(input: {
  tenantId: string;
  userId: string;
  agency: string;
  brief: string;
  category: 'MARKETING' | 'UTILITY';
  /** Texto actual para mejorarlo (opcional) */
  current?: string;
}): Promise<PiloTemplateDraft> {
  const ask = [
    `Agencia: ${input.agency || 'la agencia'}`,
    `Tipo: ${input.category === 'MARKETING' ? 'promoción' : 'aviso (no promocional, sin ventas)'}`,
    `Lo que quiere comunicar: ${input.brief}`,
    input.current ? `Mejora este texto (respeta sus datos):\n${input.current}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  // Dos intentos: si el texto no pasa las reglas de Meta, se le pide a Pilo otra vez
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await askClaude({
      tenantId: input.tenantId,
      userId: input.userId,
      kind: 'CAMPAIGN_DRAFT',
      system: SYSTEM,
      messages: [{ role: 'user', content: ask }],
      maxTokens: 1500,
      effort: 'low',
      jsonSchema: jsonSchema as unknown as Record<string, unknown>,
    });
    let parsed: z.SafeParseReturnType<unknown, PiloTemplateDraft>;
    try {
      parsed = outSchema.safeParse(JSON.parse(raw));
    } catch {
      continue;
    }
    if (!parsed.success) continue;
    const d = parsed.data;
    // Solo variables conocidas
    const body = d.body.trim().replace(/\{\{\s*(?!nombre\b|destino\b|agencia\b)[^}]*\}\}/g, '');
    if (templateBodyError(body)) continue;
    return { title: d.title.trim().slice(0, 40), headerText: d.headerText.replace(/\{\{[^}]*\}\}/g, '').trim().slice(0, 60), body, footer: d.footer.trim().slice(0, 60) };
  }
  throw new AiError('Pilo no logró un texto que cumpla las reglas de Meta. Intenta describirlo de otra forma.', 422);
}
