import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { LEAD_STAGES, actorName, leadScope, logLeadActivity } from '@/lib/leads';

export const dynamic = 'force-dynamic';

const schema = z.object({
  type: z.enum(['NOTE', 'CALL', 'WHATSAPP']),
  body: z.string().trim().min(1, 'Escribe algo').max(2000),
});

/**
 * Registrar una nota, llamada o WhatsApp en la linea de tiempo.
 * Una llamada o WhatsApp a un prospecto "Nuevo" lo pasa a "Contactado".
 */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('prospectos', 'edit');
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const lead = await prisma.lead.findFirst({ where: { id: params.id, ...leadScope(access) }, select: { id: true, stage: true } });
    if (!lead) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 });

    const name = await actorName(access.userId);
    const contacted = lead.stage === 'NEW' && parsed.data.type !== 'NOTE';
    await prisma.$transaction(async (tx) => {
      await logLeadActivity(tx, { tenantId: access.tenantId, leadId: lead.id, type: parsed.data.type, body: parsed.data.body, userId: access.userId, actorName: name });
      if (contacted) {
        await tx.lead.update({ where: { id: lead.id }, data: { stage: 'CONTACTED', stageChangedAt: new Date() } });
        await logLeadActivity(tx, {
          tenantId: access.tenantId,
          leadId: lead.id,
          type: 'STAGE',
          body: `${LEAD_STAGES.NEW.label} → ${LEAD_STAGES.CONTACTED.label}`,
          userId: access.userId,
          actorName: name,
        });
      }
    });
    return NextResponse.json({ ok: true, stage: contacted ? 'CONTACTED' : lead.stage }, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error adding lead activity:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
