import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { CampaignError, campaignConnections, createTemplate } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { templateDraftSchema, templateShape } from '@/lib/campaigns-shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_IMAGE = 5 * 1024 * 1024;

// Plantillas de los numeros que esta persona puede usar (con su estado en Meta)
export async function GET() {
  try {
    const access = await campaignAccess();
    const conns = await campaignConnections(access);
    const rows = await prisma.waMetaTemplate.findMany({
      where: { tenantId: access.tenantId, connectionId: { in: conns.map((c) => c.id) } },
      orderBy: [{ syncedAt: 'desc' }],
      take: 300,
    });
    const label = new Map(conns.map((c) => [c.id, c.displayName ?? 'WhatsApp']));
    const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } });
    return NextResponse.json({
      connections: conns.map((c) => ({ id: c.id, label: c.displayName ?? 'WhatsApp', isDefault: c.isDefault })),
      templates: rows.map((t) => ({
        id: t.id,
        connectionId: t.connectionId,
        connection: label.get(t.connectionId) ?? 'WhatsApp',
        name: t.name,
        language: t.language,
        category: t.category,
        status: t.status,
        rejectedReason: t.rejectedReason,
        fromNiix: !!t.createdById,
        shape: templateShape(t.components),
        syncedAt: t.syncedAt.toISOString(),
      })),
      canCreate: access.can('campanas', 'create'),
      agency: tenant?.name ?? '',
    });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudieron cargar las plantillas');
  }
}

// Crear una plantilla y mandarla a revision de Meta (formulario: data = JSON, image = archivo opcional)
export async function POST(request: NextRequest) {
  try {
    const access = await campaignAccess('create');
    if (!rateLimit(`campaign-template:${access.tenantId}`, 20, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Muchas plantillas seguidas. Intenta en un rato.' }, { status: 429 });
    }
    const form = await request.formData().catch(() => null);
    if (!form) throw new CampaignError('Datos inválidos');
    let raw: unknown = null;
    try {
      raw = JSON.parse(String(form.get('data') ?? ''));
    } catch {
      throw new CampaignError('Datos inválidos');
    }
    const draft = templateDraftSchema.parse(raw);
    const file = form.get('image');
    let image = null;
    if (draft.headerType === 'IMAGE' && file instanceof File) {
      if (!/^image\/(jpeg|png)$/.test(file.type)) throw new CampaignError('La imagen debe ser JPG o PNG.');
      if (file.size > MAX_IMAGE) throw new CampaignError('La imagen debe pesar menos de 5 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Que de verdad sea JPG o PNG (no solo lo que dice el navegador)
      const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      if (!jpg && !png) throw new CampaignError('La imagen debe ser JPG o PNG.');
      image = { bytes, mime: jpg ? 'image/jpeg' : 'image/png', name: (file.name || 'imagen').replace(/\.[^.]+$/, '') + (jpg ? '.jpg' : '.png') };
    }
    const id = await createTemplate(access, draft, image);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo enviar la plantilla a Meta');
  }
}
