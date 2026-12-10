import { randomBytes } from 'crypto';
import type { Plan, SignupOffer } from '@prisma/client';
import { prisma } from './prisma';
import { offerState } from './offer-math';

// Enlaces de registro con descuento (/register?oferta=<token>)
export * from './offer-math';

export const newOfferToken = () => randomBytes(18).toString('base64url');

export type ValidOffer = SignupOffer & { plan: Plan | null };

/** Enlace vigente por token, o el motivo por el que no sirve. */
export async function findValidOffer(token: string | null | undefined): Promise<{ offer: ValidOffer } | { error: string }> {
  if (!token || !/^[A-Za-z0-9_-]{16,40}$/.test(token)) return { error: 'El enlace no es válido.' };
  const offer = await prisma.signupOffer.findUnique({ where: { token }, include: { plan: true } });
  if (!offer) return { error: 'El enlace no es válido.' };
  const state = offerState(offer);
  if (state === 'expired') return { error: 'Este enlace ya venció. Pide uno nuevo.' };
  if (state === 'used') return { error: 'Este enlace ya se usó.' };
  if (state === 'disabled') return { error: 'Este enlace fue desactivado.' };
  if (offer.plan && !offer.plan.isActive) return { error: 'El plan de este enlace ya no está disponible.' };
  return { offer };
}
