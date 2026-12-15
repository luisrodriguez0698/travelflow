import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { rateLimit } from '@/lib/rate-limit';
import { aiStatus } from '@/lib/ai';
import {
  DEFAULT_PILO_INTAKE,
  DEFAULT_PILO_STAGES,
  PILO_INTAKE_ITEM_MAX,
  PILO_INTAKE_MAX,
  PILO_MAX,
  PILO_STAGES_MAX,
  PILO_STAGES_MIN,
  PILO_STAGE_HINT_MAX,
  PILO_STAGE_LABEL_MAX,
  cleanPiloIntake,
  cleanPiloStages,
  sameList,
  sameStages,
} from '@/lib/pilo-instructions';

export const dynamic = 'force-dynamic';

/** Instrucciones para Pilo de la agencia, sus etapas y si su plan incluye Pilo IA. */
export async function GET() {
  try {
    const access = await requireAccess('configuracion');
    const [tenant, status] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true, piloTone: true, piloPolicies: true, piloFaq: true, piloStages: true, piloAskFirst: true, piloIntake: true } }),
      aiStatus(access.tenantId),
    ]);
    return NextResponse.json({
      included: status.included,
      agencyName: tenant?.name ?? '',
      instructions: { piloTone: tenant?.piloTone ?? '', piloPolicies: tenant?.piloPolicies ?? '', piloFaq: tenant?.piloFaq ?? '' },
      stages: cleanPiloStages(tenant?.piloStages),
      defaultStages: DEFAULT_PILO_STAGES,
      askFirst: tenant?.piloAskFirst ?? true,
      intake: cleanPiloIntake(tenant?.piloIntake),
    });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    console.error('Pilo instructions load failed:', error);
    return NextResponse.json({ error: 'No se pudieron cargar las instrucciones' }, { status: 500 });
  }
}

const text = z.string().trim().max(PILO_MAX, `Máximo ${PILO_MAX} caracteres por apartado`);
const stage = z.object({
  label: z.string().trim().min(1, 'Ponle nombre a cada etapa').max(PILO_STAGE_LABEL_MAX, `El nombre de una etapa va hasta ${PILO_STAGE_LABEL_MAX} letras`),
  hint: z.string().trim().max(PILO_STAGE_HINT_MAX, `La descripción de una etapa va hasta ${PILO_STAGE_HINT_MAX} letras`),
});
const schema = z.object({
  piloTone: text,
  piloPolicies: text,
  piloFaq: text,
  stages: z
    .array(stage)
    .min(PILO_STAGES_MIN, `Deja al menos ${PILO_STAGES_MIN} etapas`)
    .max(PILO_STAGES_MAX, `Máximo ${PILO_STAGES_MAX} etapas`)
    .refine((list) => new Set(list.map((s) => s.label.toLowerCase())).size === list.length, 'Hay dos etapas con el mismo nombre')
    .optional(),
  askFirst: z.boolean().optional(),
  intake: z.array(z.string().trim().max(PILO_INTAKE_ITEM_MAX, `Cada dato va hasta ${PILO_INTAKE_ITEM_MAX} letras`)).max(PILO_INTAKE_MAX, `Máximo ${PILO_INTAKE_MAX} datos`).optional(),
});

export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    if (!rateLimit(`pilo-instructions:${access.userId}`, 20, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const d = parsed.data;
    const stages = d.stages ? cleanPiloStages(d.stages) : undefined;
    const intake = d.intake ? cleanPiloIntake(d.intake) : undefined;
    await prisma.tenant.update({
      where: { id: access.tenantId },
      data: {
        piloTone: d.piloTone || null,
        piloPolicies: d.piloPolicies || null,
        piloFaq: d.piloFaq || null,
        // Iguales a las estandar = se guarda null (si mañana mejoran las estandar, les llegan)
        ...(d.askFirst !== undefined ? { piloAskFirst: d.askFirst } : {}),
        ...(intake ? { piloIntake: sameList(intake, DEFAULT_PILO_INTAKE) ? Prisma.DbNull : intake } : {}),
        ...(stages ? { piloStages: sameStages(stages, DEFAULT_PILO_STAGES) ? Prisma.DbNull : (stages as unknown as Prisma.InputJsonValue) } : {}),
      },
    });
    return NextResponse.json({ ok: true, stages: stages ?? null, intake: intake ?? null });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    console.error('Pilo instructions save failed:', error);
    return NextResponse.json({ error: 'No se pudieron guardar las instrucciones' }, { status: 500 });
  }
}
