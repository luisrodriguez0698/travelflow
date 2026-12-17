import { NextRequest, NextResponse } from 'next/server';
import { logSecurityEvent } from '@/lib/security-events';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { z } from 'zod';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { checkSecondFactor, newRecoveryCodes, newTotpSecret, openSecret, otpauthUrl, sealSecret, verifyTotp } from '@/lib/totp';

export const dynamic = 'force-dynamic';

// Verificacion en dos pasos del usuario en sesion (Mi perfil).
// setup -> muestra QR; enable -> confirma con un codigo; disable -> contraseña + codigo;
// recovery -> codigos de respaldo nuevos.

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('setup') }),
  z.object({ action: z.literal('enable'), code: z.string().trim().min(6).max(12) }),
  z.object({ action: z.literal('disable'), password: z.string().min(1), code: z.string().trim().min(6).max(12) }),
  z.object({ action: z.literal('recovery'), password: z.string().min(1), code: z.string().trim().min(6).max(12) }),
]);

export async function GET() {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { totpEnabledAt: true, totpRecoveryCodes: true } });
  return NextResponse.json({ enabled: Boolean(user?.totpEnabledAt), enabledAt: user?.totpEnabledAt ?? null, recoveryLeft: user?.totpRecoveryCodes.length ?? 0 });
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!rateLimit(`2fa:${session.id}`, 10, 15 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Revisa los datos' }, { status: 400 });
    const body = parsed.data;

    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { id: true, tenantId: true, email: true, password: true, totpSecret: true, totpEnabledAt: true, totpRecoveryCodes: true },
    });
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    if (body.action === 'setup') {
      if (user.totpEnabledAt) return NextResponse.json({ error: 'Ya está activada' }, { status: 400 });
      const secret = newTotpSecret();
      await prisma.user.update({ where: { id: user.id }, data: { totpSecret: sealSecret(secret), totpEnabledAt: null, totpRecoveryCodes: [] } });
      const qr = await QRCode.toDataURL(otpauthUrl(user.email, secret), { margin: 1, width: 220 });
      return NextResponse.json({ secret, qr });
    }

    if (body.action === 'enable') {
      if (user.totpEnabledAt) return NextResponse.json({ error: 'Ya está activada' }, { status: 400 });
      if (!user.totpSecret) return NextResponse.json({ error: 'Primero escanea el código QR' }, { status: 400 });
      if (!verifyTotp(openSecret(user.totpSecret), body.code)) {
        return NextResponse.json({ error: 'El código no coincide. Revisa que la hora de tu celular sea automática.' }, { status: 400 });
      }
      const codes = newRecoveryCodes();
      await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpRecoveryCodes: codes.hashed } });
      void logSecurityEvent({ type: 'TWO_FACTOR_ENABLED', tenantId: user.tenantId, userId: user.id, email: user.email, headers: request.headers });
      return NextResponse.json({ ok: true, recoveryCodes: codes.plain });
    }

    // disable / recovery: piden contraseña y un codigo (de la app o de respaldo)
    if (!user.totpEnabledAt) return NextResponse.json({ error: 'No está activada' }, { status: 400 });
    if (!(await bcrypt.compare(body.password, user.password))) {
      return NextResponse.json({ error: 'La contraseña no es correcta' }, { status: 400 });
    }
    const check = checkSecondFactor(user, body.code);
    if (!check.ok) {
      void logSecurityEvent({ type: 'TWO_FACTOR_FAILED', tenantId: user.tenantId, userId: user.id, email: user.email, headers: request.headers, details: { where: 'perfil' } });
      return NextResponse.json({ error: 'El código no es correcto' }, { status: 400 });
    }

    if (body.action === 'disable') {
      await prisma.user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null, totpRecoveryCodes: [] } });
      void logSecurityEvent({ type: 'TWO_FACTOR_DISABLED', tenantId: user.tenantId, userId: user.id, email: user.email, headers: request.headers });
      return NextResponse.json({ ok: true });
    }
    const codes = newRecoveryCodes();
    await prisma.user.update({ where: { id: user.id }, data: { totpRecoveryCodes: codes.hashed } });
    return NextResponse.json({ ok: true, recoveryCodes: codes.plain });
  } catch (error) {
    console.error('2FA error:', error);
    return NextResponse.json({ error: 'No se pudo completar. Intenta de nuevo.' }, { status: 500 });
  }
}
