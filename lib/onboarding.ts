import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';

// "Configura tu agencia": pasos para dejar lista una agencia nueva. Cada uno se
// palomea solo segun lo que ya existe en el sistema.

export type OnboardingStepId = 'agency' | 'catalog' | 'team' | 'commissions' | 'quote' | 'website';

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
}

/** Solo para quien administra la agencia (puede editar Configuracion). */
export async function getOnboarding(access: Access): Promise<OnboardingStep[] | null> {
  if (!access.can('configuracion', 'edit')) return null;
  const tenantId = access.tenantId;
  const [tenant, destinations, hotels, users, invitations, paySettings, bookings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { logo: true, phone: true, email: true, customDomain: true, subdomain: true } }),
    prisma.destination.count({ where: { tenantId } }),
    prisma.hotel.count({ where: { tenantId } }),
    prisma.user.count({ where: { tenantId, deletedAt: null } }),
    prisma.invitation.count({ where: { tenantId } }),
    prisma.agentPaySetting.count({ where: { tenantId } }),
    prisma.booking.count({ where: { tenantId } }),
  ]);
  if (!tenant) return null;

  return [
    {
      id: 'agency',
      title: 'Logo y datos de tu agencia',
      description: 'Aparecen en los PDF, en el link de la cotización y en el portal del cliente.',
      href: '/settings',
      cta: 'Configurar',
      done: !!tenant.logo && !!tenant.phone?.trim() && !!tenant.email?.trim(),
    },
    {
      id: 'catalog',
      title: 'Tu primer destino u hotel',
      description: 'Captúralos una vez y elígelos al cotizar, con fotos para el cliente.',
      href: destinations ? '/hotels' : '/destinations',
      cta: 'Agregar',
      done: destinations > 0 && hotels > 0,
    },
    {
      id: 'team',
      title: 'Invita a tu equipo',
      description: 'Cada agente con su usuario, su rol y solo lo que le toca ver.',
      href: '/users',
      cta: 'Invitar',
      done: users > 1 || invitations > 0,
    },
    {
      id: 'commissions',
      title: 'Configura las comisiones',
      description: 'Sueldo y porcentaje de cada agente: el sistema calcula lo que se le debe.',
      href: '/commissions',
      cta: 'Configurar',
      done: paySettings > 0,
    },
    {
      id: 'quote',
      title: 'Haz tu primera cotización',
      description: 'Mándala con su link: verás cuándo la abre y si quiere apartar.',
      href: '/quotations/new',
      cta: 'Cotizar',
      done: bookings > 0,
    },
    {
      id: 'website',
      title: 'Publica tu página web',
      description: 'Tu dominio propio: las consultas llegan directo a Prospectos.',
      href: '/settings',
      cta: 'Ver opciones',
      done: !!tenant.customDomain || !!tenant.subdomain,
    },
  ];
}
