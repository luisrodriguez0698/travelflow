import { prisma } from './prisma';

// Planes que ve el publico (pagina de NIIX y registro). Sin datos internos.

export const publicPlanSelect = {
  id: true,
  name: true,
  description: true,
  priceMonthly: true,
  priceYearly: true,
  currency: true,
  trialDays: true,
  modules: true,
  maxUsers: true,
  maxStorageMb: true,
  maxWaMessages: true,
  maxAiRequests: true,
  maxCampaignContacts: true,
  features: true,
  highlighted: true,
  badge: true,
  compareAtPrice: true,
  promoLabel: true,
  promoStartsAt: true,
  promoEndsAt: true,
} as const;

export interface PublicPlan {
  id: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  priceYearly: number | null;
  currency: string;
  trialDays: number;
  modules: string[];
  maxUsers: number | null;
  maxStorageMb: number | null;
  maxWaMessages: number | null;
  maxAiRequests: number | null;
  maxCampaignContacts: number | null;
  features: string[];
  highlighted: boolean;
  badge: string | null;
  compareAtPrice: number | null;
  promoLabel: string | null;
  promoStartsAt: Date | null;
  promoEndsAt: Date | null;
}

/** Planes activos y visibles; con `includeId` se agrega uno privado (enlace directo). */
export async function getPublicPlans(includeId?: string | null): Promise<PublicPlan[]> {
  try {
    return await prisma.plan.findMany({
      where: { isActive: true, OR: [{ isPublic: true }, ...(includeId ? [{ id: includeId }] : [])] },
      orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }],
      select: publicPlanSelect,
    });
  } catch (error) {
    // Tabla aun no creada (falta prisma db push)
    console.error('Public plans read failed:', error);
    return [];
  }
}
