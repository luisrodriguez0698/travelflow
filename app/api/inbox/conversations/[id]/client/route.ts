import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { InboxError, loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { digitsOnly, waRecipient } from '@/lib/inbox-shared';
import { formatPhone, parsePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const last10 = (v: string | null | undefined) => digitsOnly(v).slice(-10);

/** "+5219612385401" (WhatsApp) -> "+52 9612385401" (formato de Clientes) */
function clientPhone(raw: string | null | undefined): string | null {
  const d = digitsOnly(raw);
  if (d.length < 8) return null;
  const { country, national } = parsePhone(`+${waRecipient(d)}`);
  return formatPhone(country, national) || null;
}

/**
 * Cliente de NIIX para el contacto del chat (para cotizar o vender desde la Bandeja):
 * el que ya esta ligado, uno con el mismo telefono, o uno nuevo con su nombre y telefono.
 * Queda ligado al contacto y a su prospecto.
 */
export async function POST(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!access.can('clientes', 'create') && !access.can('cotizaciones', 'create') && !access.can('ventas', 'create')) {
      throw new InboxError('No tienes permiso para crear clientes.', 403);
    }
    const conv = await loadConversation(params.id, access);
    const lead = conv.leadId ? await prisma.lead.findFirst({ where: { id: conv.leadId, tenantId: access.tenantId }, select: { id: true, clientId: true, fullName: true, email: true } }) : null;

    let clientId = conv.contact.clientId ?? lead?.clientId ?? null;
    // Que siga existiendo y sea de esta agencia
    if (clientId && !(await prisma.client.findFirst({ where: { id: clientId, tenantId: access.tenantId }, select: { id: true } }))) clientId = null;

    let created = false;
    if (!clientId) {
      const phone = clientPhone(conv.contact.phone);
      const tail = last10(phone);
      if (tail.length === 10) {
        const same = await prisma.client.findMany({ where: { tenantId: access.tenantId, phone: { endsWith: tail.slice(-4) } }, select: { id: true, phone: true }, take: 20 });
        clientId = same.find((c) => last10(c.phone) === tail)?.id ?? null;
      }
      if (!clientId) {
        const name = (conv.contact.name?.trim() || lead?.fullName?.trim() || phone || 'Cliente').slice(0, 120);
        const client = await prisma.client.create({
          data: { tenantId: access.tenantId, fullName: name, phone, email: lead?.email ?? null, createdBy: access.userId },
          select: { id: true },
        });
        clientId = client.id;
        created = true;
      }
    }

    await prisma.$transaction([
      prisma.inboxContact.update({ where: { id: conv.contactId }, data: { clientId } }),
      ...(lead && lead.clientId !== clientId ? [prisma.lead.update({ where: { id: lead.id }, data: { clientId } })] : []),
    ]);
    return NextResponse.json({ clientId, leadId: lead?.id ?? null, created });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo preparar el cliente');
  }
}
