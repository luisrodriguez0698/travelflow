import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canManageShared, InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { waQuota } from '@/lib/wa-reminders';
import { WA_TEMPLATE_KEY_LIST, type WaTemplateKey } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

// Avisos automaticos por WhatsApp: interruptor, plantillas de Meta y uso del mes
export async function GET() {
  try {
    const access = await inboxAccess();
    const [tenant, templates, quota] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { waAutoReminders: true } }),
      prisma.waTemplate.findMany({ where: { tenantId: access.tenantId }, select: { key: true, metaName: true, language: true } }),
      waQuota(access.tenantId),
    ]);
    return NextResponse.json({ autoReminders: tenant?.waAutoReminders ?? false, templates, quota, canManage: canManageShared(access) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los avisos');
  }
}

const schema = z.object({
  autoReminders: z.boolean().optional(),
  templates: z
    .array(
      z.object({
        key: z.enum(WA_TEMPLATE_KEY_LIST as [WaTemplateKey, ...WaTemplateKey[]]),
        // Nombres de plantilla de Meta: minusculas, numeros y guion bajo
        metaName: z.string().trim().regex(/^[a-z0-9_]{0,512}$/, 'El nombre de la plantilla solo lleva minúsculas, números y _'),
        language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Idioma inválido (p. ej. es_MX)'),
      }),
    )
    .max(10)
    .optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede cambiar los avisos automáticos.', 403);
    const input = schema.parse(await request.json().catch(() => null));
    if (input.autoReminders !== undefined) {
      await prisma.tenant.update({ where: { id: access.tenantId }, data: { waAutoReminders: input.autoReminders } });
    }
    for (const t of input.templates ?? []) {
      if (!t.metaName) {
        await prisma.waTemplate.deleteMany({ where: { tenantId: access.tenantId, key: t.key } });
        continue;
      }
      await prisma.waTemplate.upsert({
        where: { tenantId_key: { tenantId: access.tenantId, key: t.key } },
        create: { tenantId: access.tenantId, key: t.key, metaName: t.metaName, language: t.language },
        update: { metaName: t.metaName, language: t.language },
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron guardar los avisos');
  }
}
