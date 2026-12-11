import crypto from 'crypto';
import { prisma } from './prisma';
import { sendBillingEmail } from './emails/billing-email';

// Confirmacion del correo al registrarse. No bloquea la entrada: mientras falte,
// se muestra un aviso con "reenviar". En la base solo se guarda el hash del token.

export const hashVerifyToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** Genera un link nuevo (el anterior deja de servir) y lo manda por correo. Nunca lanza error. */
export async function issueEmailVerification(userId: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, emailVerifiedAt: true } });
    if (!user || user.emailVerifiedAt) return;
    const token = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({ where: { id: userId }, data: { emailVerifyToken: hashVerifyToken(token) } });
    await sendBillingEmail({
      to: user.email,
      subject: 'Confirma tu correo · NIIX',
      heading: 'Confirma tu correo',
      paragraphs: [
        `Hola${user.name ? ` ${user.name}` : ''}, gracias por registrarte en NIIX.`,
        'Confirma que este correo es tuyo para que podamos avisarte de pagos, recordatorios y recuperar tu cuenta si olvidas la contraseña.',
        'Si no fuiste tú, ignora este mensaje.',
      ],
      ctaLabel: 'Confirmar mi correo',
      ctaPath: `/verificar-correo?token=${token}`,
      tone: 'info',
    });
  } catch (error) {
    console.error('Email verification send failed:', error);
  }
}

/** Marca el correo como confirmado. Devuelve false si el link no es valido o ya se uso. */
export async function confirmEmail(token: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const user = await prisma.user.findUnique({ where: { emailVerifyToken: hashVerifyToken(token) }, select: { id: true } });
  if (!user) return false;
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date(), emailVerifyToken: null } });
  return true;
}
