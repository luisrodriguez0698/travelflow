import { prismaBase } from '@/lib/prisma';
import { notifyUsers, usersWithPermission } from '@/lib/activity';
import { LEAD_STAGES } from '@/lib/lead-rules';

// Rastreo de la cotizacion compartida (/c/<token>): cuantas veces la abrio el
// cliente y el boton "Quiero apartar". Los avisos al agente llevan un limite
// para no saturar si el cliente la abre muchas veces.

const NOTIFY_EVERY_MS = 4 * 60 * 60 * 1000;

// Las vistas previas de WhatsApp, Facebook, Telegram... abren el link solas al
// pegarlo: no son el cliente.
const BOT_UA =
  /bot|crawler|spider|whatsapp|facebookexternalhit|facebot|telegram|slack|discord|skype|linkedin|twitter|pinterest|embedly|preview|vkshare|google-|headless|lighthouse|curl|wget|python-requests/i;

export const isBotUserAgent = (ua: string | null | undefined) => !ua || BOT_UA.test(ua);

async function bookingInfo(bookingId: string) {
  return prismaBase.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      tenantId: true,
      createdBy: true,
      leadId: true,
      shareViews: true,
      shareNotifiedAt: true,
      quoteAcceptedAt: true,
      client: { select: { fullName: true } },
      destination: { select: { name: true } },
    },
  });
}

async function logToLead(input: { tenantId: string; leadId: string; type: 'VIEW' | 'ACCEPT' | 'STAGE'; body: string; actorName: string }) {
  await prismaBase.leadActivity.create({ data: { ...input, userId: null } });
  await prismaBase.lead.update({ where: { id: input.leadId }, data: { lastActivityAt: new Date() } });
}

/**
 * El cliente abrio su cotizacion: suma la vista y, como maximo cada 4 horas,
 * avisa al agente y lo anota en la linea de tiempo del prospecto. Nunca lanza error.
 */
export async function registerQuoteView(bookingId: string) {
  try {
    await prismaBase.booking.update({ where: { id: bookingId }, data: { shareViews: { increment: 1 }, shareLastViewedAt: new Date() } });
    const b = await bookingInfo(bookingId);
    if (!b) return;
    if (b.shareNotifiedAt && Date.now() - b.shareNotifiedAt.getTime() < NOTIFY_EVERY_MS) return;
    await prismaBase.booking.update({ where: { id: b.id }, data: { shareNotifiedAt: new Date() } });

    const client = b.client?.fullName ?? 'Tu cliente';
    const first = b.shareViews <= 1;
    if (b.createdBy) {
      await notifyUsers({
        tenantId: b.tenantId,
        userIds: [b.createdBy],
        actorName: client,
        type: 'QUOTE',
        title: first ? `${client} abrió tu cotización 👀` : `${client} volvió a ver tu cotización 👀`,
        body: `${b.destination?.name ? `${b.destination.name} · ` : ''}vista ${b.shareViews} ${b.shareViews === 1 ? 'vez' : 'veces'}. Buen momento para escribirle.`,
        url: `/quotations/${b.id}`,
      });
    }
    if (b.leadId) {
      await logToLead({
        tenantId: b.tenantId,
        leadId: b.leadId,
        type: 'VIEW',
        body: first ? 'Abrió la cotización' : `Volvió a ver la cotización (${b.shareViews} veces)`,
        actorName: client,
      });
    }
  } catch (error) {
    console.error('Quote view error:', error);
  }
}

/**
 * El cliente presiono "Quiero apartar": se registra, se avisa al agente (o a
 * quienes asignan prospectos) y el prospecto pasa a "Por apartar".
 */
export interface QuoteAcceptance {
  name?: string | null;
  signature?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export async function acceptQuote(bookingId: string, proof: QuoteAcceptance = {}) {
  const b = await bookingInfo(bookingId);
  if (!b) return;
  const evidence = {
    quoteAcceptedName: proof.name || null,
    quoteSignature: proof.signature || null,
    quoteAcceptedIp: proof.ip || null,
    quoteAcceptedUa: proof.userAgent || null,
  };
  // Doble clic o volvio a presionarlo: no se repite el aviso (pero si firmo ahora, se guarda la firma)
  if (b.quoteAcceptedAt && Date.now() - b.quoteAcceptedAt.getTime() < 60 * 60 * 1000) {
    if (proof.signature || proof.name) await prismaBase.booking.update({ where: { id: b.id }, data: { quoteAcceptedAt: new Date(), ...evidence } });
    return;
  }
  await prismaBase.booking.update({ where: { id: b.id }, data: { quoteAcceptedAt: new Date(), ...evidence } });

  const client = b.client?.fullName ?? 'Tu cliente';
  const userIds = b.createdBy ? [b.createdBy] : await usersWithPermission(b.tenantId, 'prospectos', 'assign');
  await notifyUsers({
    tenantId: b.tenantId,
    userIds,
    actorName: client,
    type: 'QUOTE',
    title: `¡${client} quiere apartar! 🎉`,
    body: `Presionó «Quiero apartar» en su cotización${b.destination?.name ? ` a ${b.destination.name}` : ''}. Escríbele para cerrar.`,
    url: `/quotations/${b.id}`,
  });

  if (b.leadId) {
    const lead = await prismaBase.lead.findUnique({ where: { id: b.leadId }, select: { id: true, stage: true } });
    if (!lead) return;
    await logToLead({ tenantId: b.tenantId, leadId: lead.id, type: 'ACCEPT', body: 'Presionó «Quiero apartar» en su cotización', actorName: client });
    if (['NEW', 'CONTACTED', 'QUOTED'].includes(lead.stage)) {
      await prismaBase.lead.update({ where: { id: lead.id }, data: { stage: 'TO_BOOK', stageChangedAt: new Date() } });
      const from = LEAD_STAGES[lead.stage as keyof typeof LEAD_STAGES].label;
      await logToLead({ tenantId: b.tenantId, leadId: lead.id, type: 'STAGE', body: `${from} → ${LEAD_STAGES.TO_BOOK.label}`, actorName: client });
    }
  }
}
