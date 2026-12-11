import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { DEFAULT_ROLES } from '@/lib/permissions';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { notifyPlatformAdmins } from '@/lib/billing-notify';
import { sendWelcomeEmail } from '@/lib/account-jobs';
import { issueEmailVerification } from '@/lib/email-verify';
import { addMonths, discountText, findValidOffer, type ValidOffer } from '@/lib/offers';

const signupSchema = z.object({
  email: z.string().email('Correo inválido'),
  password: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE),
  agencyName: z.string().min(1, 'El nombre de la agencia es requerido'),
  phone: z.string().min(1, 'El teléfono es requerido'),
  address: z.string().optional(),
  planId: z.string().max(40).optional(),
  interval: z.enum(['MONTHLY', 'YEARLY']).optional(),
  offerToken: z.string().max(60).optional(),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Acepta los términos y el aviso de privacidad para continuar' }) }),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    }
    const { email, password, agencyName, phone, address, planId, interval = 'MONTHLY', offerToken } = parsed.data;

    // Rate limit: 5 registros por IP por hora
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
    const rl = rateLimit(`signup:${ip}`, 5, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiados registros desde esta dirección. Intenta de nuevo más tarde.' },
        { status: 429 }
      );
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: 'Este correo ya está registrado' },
        { status: 400 }
      );
    }

    // Plan elegido: obligatorio en cuanto existe al menos un plan a la venta
    const activePlans = await prisma.plan.count({ where: { isActive: true } });
    const plan = planId ? await prisma.plan.findFirst({ where: { id: planId, isActive: true } }) : null;
    if (activePlans > 0 && !plan) {
      return NextResponse.json({ error: 'Elige un plan para tu agencia' }, { status: 400 });
    }
    const chosenInterval = interval === 'YEARLY' && plan?.priceYearly != null ? 'YEARLY' : 'MONTHLY';
    const settings = await getPlatformSettings();

    // Enlace con descuento: vigente, de este correo y de este plan
    let offer: ValidOffer | null = null;
    if (offerToken) {
      const found = await findValidOffer(offerToken);
      if ('error' in found) return NextResponse.json({ error: found.error }, { status: 400 });
      offer = found.offer;
      if (offer.email && offer.email.toLowerCase() !== email.trim().toLowerCase()) {
        return NextResponse.json({ error: 'Este enlace es para otro correo.' }, { status: 400 });
      }
      if (offer.planId && plan?.id !== offer.planId) {
        return NextResponse.json({ error: 'Este enlace es para otro plan.' }, { status: 400 });
      }
    }
    const trialDays = offer?.trialDays ?? plan?.trialDays ?? 0;

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create tenant, user, and default roles in a transaction
    const result = await prisma.$transaction(async (tx: any) => {
      // El enlace se "gasta" aqui mismo: si dos personas lo usan a la vez, solo una entra
      if (offer) {
        const claimed = await tx.signupOffer.updateMany({
          where: { id: offer.id, disabledAt: null, expiresAt: { gt: new Date() }, uses: { lt: offer.maxUses } },
          data: { uses: { increment: 1 } },
        });
        if (claimed.count === 0) throw new Error('OFFER_GONE');
      }

      const tenant = await tx.tenant.create({
        data: {
          name: agencyName,
          email: email,
          phone: phone,
          address: address || '',
          termsAcceptedAt: new Date(),
        },
      });

      // Create default roles
      const createdRoles = [];
      for (const roleData of DEFAULT_ROLES) {
        const role = await tx.role.create({
          data: {
            tenantId: tenant.id,
            name: roleData.name,
            permissions: roleData.permissions,
            isDefault: roleData.isDefault,
          },
        });
        createdRoles.push(role);
      }

      // Find Admin role
      const adminRole = createdRoles.find((r: any) => r.name === 'Admin');

      const user = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          name: agencyName,
          tenantId: tenant.id,
          role: 'Admin',
          roleId: adminRole?.id,
        },
      });

      // Suscripcion: con dias de prueba entra en prueba; sin prueba falta el primer pago
      if (plan) {
        const now = new Date();
        const trial = trialDays > 0;
        const trialEndsAt = trial ? new Date(now.getTime() + trialDays * 86_400_000) : null;
        // El descuento por meses cuenta desde el primer pago (despues de la prueba)
        await tx.subscription.create({
          data: {
            tenantId: tenant.id,
            planId: plan.id,
            interval: chosenInterval,
            billingMode: stripeActive(settings) ? 'STRIPE' : 'MANUAL',
            status: !settings.billingEnabled ? 'ACTIVE' : trial ? 'TRIAL' : 'PENDING',
            startedAt: now,
            trialEndsAt,
            ...(offer && {
              discountType: offer.discountType,
              discountValue: offer.discountValue,
              discountEndsAt: offer.discountMonths ? addMonths(trialEndsAt ?? now, offer.discountMonths) : null,
            }),
            notes: offer ? `Enlace con ${discountText(offer)}${offer.label ? ` (${offer.label})` : ''}.` : null,
          },
        });
      }

      if (offer) await tx.signupOffer.update({ where: { id: offer.id }, data: { usedByTenantId: tenant.id } });

      return { tenant, user };
    });

    void sendWelcomeEmail(email, agencyName);
    void issueEmailVerification(result.user.id);

    // Aviso al dueño de la plataforma
    void notifyPlatformAdmins({
      title: '🆕 Nueva agencia',
      body: `${agencyName} se registró${plan ? ` con el plan ${plan.name}` : ''}${offer ? ` usando tu enlace con ${discountText(offer)}` : ''}.`,
      url: `/admin/agencias/${result.tenant.id}`,
    });

    return NextResponse.json(
      {
        message: 'Agencia registrada exitosamente',
        tenantId: result.tenant.id,
      },
      { status: 201 }
    );
  } catch (error) {
    if ((error as Error)?.message === 'OFFER_GONE') {
      return NextResponse.json({ error: 'Este enlace ya venció o ya se usó. Pide uno nuevo.' }, { status: 400 });
    }
    console.error('Signup error:', error);
    return NextResponse.json(
      { error: 'Error al registrar la agencia' },
      { status: 500 }
    );
  }
}
