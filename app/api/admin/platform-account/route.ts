import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prismaBase } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { rateLimit } from '@/lib/rate-limit';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';

export const dynamic = 'force-dynamic';

// Cuenta solo para el panel /admin, separada de la cuenta de tu agencia. Vive en una
// "agencia" interna (isPlatform) que no sale en listas, estadisticas ni cobros.
// Para que pueda entrar al panel, su correo debe estar en PLATFORM_ADMINS (Railway).

const schema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre').max(120),
  email: z.string().trim().toLowerCase().email('Correo inválido').max(150),
  password: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE).max(200),
  currentPassword: z.string().min(1, 'Confirma con tu contraseña actual'),
});

const PLATFORM_TENANT_NAME = 'TravelFlow · Plataforma';

export async function POST(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    if (!rateLimit(`platform-account:${admin.email}`, 5, 15 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Revisa los datos' }, { status: 400 });
    const { name, email, password, currentPassword } = parsed.data;

    const me = await prismaBase.user.findFirst({ where: { email: { equals: admin.email, mode: 'insensitive' } }, select: { password: true } });
    if (!me || !(await bcrypt.compare(currentPassword, me.password))) {
      return NextResponse.json({ error: 'Tu contraseña actual no es correcta' }, { status: 400 });
    }
    if (await prismaBase.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) {
      return NextResponse.json({ error: 'Ese correo ya tiene una cuenta en TravelFlow. Usa uno que no hayas registrado.' }, { status: 400 });
    }

    const tenant =
      (await prismaBase.tenant.findFirst({ where: { isPlatform: true }, select: { id: true } })) ??
      (await prismaBase.tenant.create({ data: { name: PLATFORM_TENANT_NAME, email, phone: '', isPlatform: true }, select: { id: true } }));

    await prismaBase.user.create({
      data: { name, email, password: await bcrypt.hash(password, 12), tenantId: tenant.id, role: 'ADMIN' },
    });
    await logPlatform(admin.email, 'platform-account.create', null, { email });
    return NextResponse.json({ ok: true, email });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo crear la cuenta');
  }
}
