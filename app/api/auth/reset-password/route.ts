import { NextRequest, NextResponse } from 'next/server';
import { logSecurityEvent } from '@/lib/security-events';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';

const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token requerido'),
  password: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE),
});

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    }
    const { token, password } = parsed.data;

    // Rate limit: 5 intentos por token cada 15 minutos
    const rl = rateLimit(`reset-password:${token}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Solicita un nuevo enlace de restablecimiento.' },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { passwordResetToken: token },
    });

    if (!user || !user.passwordResetExpires) {
      return NextResponse.json({ error: 'El enlace de restablecimiento no es válido' }, { status: 400 });
    }

    if (new Date() > user.passwordResetExpires) {
      // Clear expired token
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordResetToken: null, passwordResetExpires: null },
      });
      return NextResponse.json({ error: 'El enlace ha expirado. Solicita uno nuevo.' }, { status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        passwordResetToken: null,
        passwordResetExpires: null,
        // Quien tuviera la sesion abierta con la contraseña anterior queda fuera
        sessionVersion: { increment: 1 },
      },
    });
    void logSecurityEvent({ type: 'PASSWORD_RESET', tenantId: user.tenantId, userId: user.id, email: user.email, headers: request.headers });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error in reset-password:', error);
    return NextResponse.json({ error: 'Error al restablecer la contraseña' }, { status: 500 });
  }
}
