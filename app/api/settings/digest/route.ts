import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { rateLimit } from '@/lib/rate-limit';
import { DEFAULT_DIGEST_SECTIONS, DIGEST_AUDIENCES, DIGEST_SECTION_KEYS, sendDigestPreview } from '@/lib/digest';
import { DEFAULT_DIGEST_SCHEDULE } from '@/lib/digest-sections';

export const dynamic = 'force-dynamic';

/** Configuracion del resumen por correo + el equipo para elegir destinatarios. */
export async function GET() {
  try {
    const access = await requireAccess('configuracion');
    const [setting, team] = await Promise.all([
      prisma.digestSetting.findUnique({ where: { tenantId: access.tenantId } }),
      prisma.user.findMany({
        where: { tenantId: access.tenantId, deletedAt: null, isActive: true },
        select: { id: true, name: true, email: true, role: true, roleRef: { select: { name: true } } },
        orderBy: { name: 'asc' },
      }),
    ]);
    return NextResponse.json({
      setting: setting
        ? {
            enabled: setting.enabled,
            weekly: setting.weekly,
            monthly: setting.monthly,
            weekDay: setting.weekDay,
            monthDay: setting.monthDay,
            sendHour: setting.sendHour,
            sections: setting.sections,
            audience: setting.audience,
            recipientIds: setting.recipientIds,
          }
        : { enabled: false, weekly: true, monthly: false, ...DEFAULT_DIGEST_SCHEDULE, sections: DEFAULT_DIGEST_SECTIONS, audience: 'ADMINS', recipientIds: [] },
      team: team.map((u) => ({ id: u.id, name: u.name || u.email, email: u.email, roleName: u.roleRef?.name ?? (u.role === 'ADMIN' ? 'Admin' : u.role) })),
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading digest settings:', error);
    return NextResponse.json({ error: 'No se pudo cargar' }, { status: 500 });
  }
}

const schema = z.object({
  enabled: z.boolean(),
  weekly: z.boolean(),
  monthly: z.boolean(),
  weekDay: z.number().int().min(0).max(6),
  monthDay: z.number().int().min(1).max(28),
  sendHour: z.number().int().min(0).max(23),
  sections: z.array(z.enum(DIGEST_SECTION_KEYS as [string, ...string[]])).max(20),
  audience: z.enum(DIGEST_AUDIENCES),
  recipientIds: z.array(z.string().max(60)).max(500),
});

export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const d = parsed.data;
    if (d.enabled && !d.weekly && !d.monthly) return NextResponse.json({ error: 'Elige semanal, mensual o ambos' }, { status: 400 });
    if (d.enabled && d.sections.length === 0) return NextResponse.json({ error: 'Elige al menos un apartado' }, { status: 400 });
    // Solo personas de esta agencia
    const valid = d.recipientIds.length
      ? await prisma.user.findMany({ where: { id: { in: d.recipientIds }, tenantId: access.tenantId, deletedAt: null }, select: { id: true } })
      : [];
    const recipientIds = valid.map((u) => u.id);
    if (d.enabled && d.audience === 'CUSTOM' && recipientIds.length === 0) {
      return NextResponse.json({ error: 'Elige al menos una persona que lo reciba' }, { status: 400 });
    }
    const data = {
      enabled: d.enabled,
      weekly: d.weekly,
      monthly: d.monthly,
      weekDay: d.weekDay,
      monthDay: d.monthDay,
      sendHour: d.sendHour,
      sections: [...new Set(d.sections)], audience: d.audience, recipientIds };
    await prisma.digestSetting.upsert({ where: { tenantId: access.tenantId }, create: { tenantId: access.tenantId, ...data }, update: data });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error saving digest settings:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}

/** Envia una prueba a quien la pide, con los apartados elegidos. */
export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    if (!rateLimit(`digest-preview:${access.userId}`, 5, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Ya enviaste varias pruebas. Intenta más tarde.' }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const sections = z.array(z.enum(DIGEST_SECTION_KEYS as [string, ...string[]])).max(20).safeParse(body?.sections);
    if (!sections.success || sections.data.length === 0) return NextResponse.json({ error: 'Elige al menos un apartado' }, { status: 400 });
    const sent = await sendDigestPreview(access.tenantId, access.userId, sections.data);
    if (!sent) return NextResponse.json({ error: 'Tu rol no puede ver ninguno de esos apartados' }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error sending digest preview:', error);
    return NextResponse.json({ error: 'No se pudo enviar la prueba' }, { status: 500 });
  }
}
