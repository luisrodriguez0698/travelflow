import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';
import { LEAD_STAGES, actorName, leadScope, logLeadActivity } from '@/lib/leads';
import { MESSAGE_TEMPLATES, defaultBodies, isTemplateKey, type TemplateBodies, type TemplateKey } from '@/lib/message-templates';

// Plantillas de la agencia y registro de los seguimientos enviados por WhatsApp.

/** Texto de cada plantilla: el de la agencia si lo edito, si no el del sistema. */
export async function getTemplateBodies(tenantId: string): Promise<TemplateBodies> {
  const bodies = defaultBodies();
  const custom = await prisma.messageTemplate.findMany({ where: { tenantId }, select: { key: true, body: true } });
  for (const t of custom) if (isTemplateKey(t.key) && t.body.trim()) bodies[t.key] = t.body;
  return bodies;
}

/** Seguimientos de los ultimos `days` dias para esos registros: refId -> [{key, at}] */
export async function recentFollowUps(tenantId: string, refIds: string[], days = 30) {
  const map = new Map<string, { key: string; at: Date }[]>();
  if (refIds.length === 0) return map;
  const rows = await prisma.followUp.findMany({
    where: { tenantId, refId: { in: [...new Set(refIds)] }, createdAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    select: { refId: true, key: true, createdAt: true },
  });
  for (const r of rows) {
    const list = map.get(r.refId) ?? [];
    list.push({ key: r.key, at: r.createdAt });
    map.set(r.refId, list);
  }
  return map;
}

/**
 * Se envio un WhatsApp con la plantilla `key` a la venta/cotizacion/prospecto `refId`.
 * Queda registrado (para no volver a sugerirlo) y, si hay prospecto ligado, en su
 * linea de tiempo; un prospecto "Nuevo" pasa a "Contactado".
 * Devuelve false si el registro no existe o la persona no lo puede ver.
 */
export async function recordFollowUp(access: Access, key: TemplateKey, refId: string) {
  let leadId: string | null = null;
  const canBookings = access.can('ventas') || access.can('cotizaciones');
  const booking = canBookings
    ? await prisma.booking.findFirst({ where: { id: refId, ...access.bookingScope }, select: { id: true, leadId: true } })
    : null;
  if (booking) {
    leadId = booking.leadId;
  } else if (access.can('prospectos', 'edit')) {
    const lead = await prisma.lead.findFirst({ where: { id: refId, ...leadScope(access) }, select: { id: true } });
    if (!lead) return false;
    leadId = lead.id;
  } else {
    return false;
  }

  await prisma.followUp.create({ data: { tenantId: access.tenantId, key, refId, userId: access.userId } });

  if (leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: leadId, tenantId: access.tenantId }, select: { id: true, stage: true } });
    if (lead) {
      const name = await actorName(access.userId);
      await prisma.$transaction(async (tx) => {
        await logLeadActivity(tx, {
          tenantId: access.tenantId,
          leadId: lead.id,
          type: 'WHATSAPP',
          body: `Le escribió por WhatsApp: «${MESSAGE_TEMPLATES[key].label}»`,
          userId: access.userId,
          actorName: name,
        });
        if (lead.stage === 'NEW') {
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
    }
  }
  return true;
}
