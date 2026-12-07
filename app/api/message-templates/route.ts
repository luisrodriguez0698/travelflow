import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { getTemplateBodies } from '@/lib/follow-ups';
import { MAX_TEMPLATE_LENGTH, MESSAGE_TEMPLATES, TEMPLATE_KEYS, type TemplateKey } from '@/lib/message-templates';

export const dynamic = 'force-dynamic';

// Cualquiera que mande WhatsApps desde el sistema necesita leer las plantillas
const READERS = ['prospectos', 'cotizaciones', 'ventas', 'clientes', 'configuracion'];

/** Plantillas de la agencia + nombre del agente y de la agencia (para firmar). */
export async function GET() {
  try {
    const access = await requireAccess(READERS);
    const [bodies, me] = await Promise.all([
      getTemplateBodies(access.tenantId),
      prisma.user.findUnique({ where: { id: access.userId }, select: { name: true, tenant: { select: { name: true } } } }),
    ]);
    const agency = me?.tenant.name?.trim() ?? '';
    const name = me?.name?.trim() ?? '';
    return NextResponse.json({
      bodies,
      custom: TEMPLATE_KEYS.filter((k) => bodies[k] !== MESSAGE_TEMPLATES[k].body),
      // Si el usuario se llama igual que la agencia (cuenta del dueño), no se repite
      agentName: name && name.toLowerCase() !== agency.toLowerCase() ? name.split(/\s+/)[0] : '',
      agencyName: agency,
      canEdit: access.can('configuracion', 'edit'),
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading message templates:', error);
    return NextResponse.json({ error: 'Error al cargar las plantillas' }, { status: 500 });
  }
}

const schema = z.object({
  key: z.enum(TEMPLATE_KEYS as [TemplateKey, ...TemplateKey[]]),
  // Vacio = volver al texto original
  body: z.string().max(MAX_TEMPLATE_LENGTH, `Máximo ${MAX_TEMPLATE_LENGTH} caracteres`),
});

/** Guardar (o restaurar) una plantilla. */
export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const { key } = parsed.data;
    const body = parsed.data.body.replace(/\r\n/g, '\n').trim();

    if (!body || body === MESSAGE_TEMPLATES[key].body) {
      await prisma.messageTemplate.deleteMany({ where: { tenantId: access.tenantId, key } });
    } else {
      await prisma.messageTemplate.upsert({
        where: { tenantId_key: { tenantId: access.tenantId, key } },
        create: { tenantId: access.tenantId, key, body, updatedBy: access.userId },
        update: { body, updatedBy: access.userId },
      });
    }
    return NextResponse.json({ key, body: body || MESSAGE_TEMPLATES[key].body, custom: !!body && body !== MESSAGE_TEMPLATES[key].body });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error saving message template:', error);
    return NextResponse.json({ error: 'No se pudo guardar la plantilla' }, { status: 500 });
  }
}
