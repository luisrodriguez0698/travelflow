import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';

// "Configura tu agencia": pasos para dejar lista una agencia nueva. Cada uno se
// palomea solo segun lo que ya existe en el sistema.

export type OnboardingStepId = 'agency' | 'bank' | 'catalog' | 'supplier' | 'team' | 'commissions' | 'quote' | 'website';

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
  const [tenant, destinations, hotels, users, invitations, paySettings, bookings, banks, suppliers] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { logo: true, phone: true, email: true, customDomain: true, subdomain: true } }),
    prisma.destination.count({ where: { tenantId } }),
    prisma.hotel.count({ where: { tenantId } }),
    prisma.user.count({ where: { tenantId, deletedAt: null } }),
    prisma.invitation.count({ where: { tenantId } }),
    prisma.agentPaySetting.count({ where: { tenantId } }),
    prisma.booking.count({ where: { tenantId } }),
    prisma.bankAccount.count({ where: { tenantId, deletedAt: null } }),
    prisma.supplier.count({ where: { tenantId } }),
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
      id: 'bank',
      title: 'Agrega tus cuentas de banco',
      description: 'Banco, tarjeta o caja de efectivo. Cada abono y cada pago se registra en la cuenta donde entra o sale el dinero.',
      href: '/banks',
      cta: 'Agregar cuenta',
      done: banks > 0,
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
      id: 'supplier',
      title: 'Da de alta a tus proveedores',
      description: 'Hoteles, aerolíneas o mayoristas a quienes les pagas. Así sabes cuánto les debes por cada venta.',
      href: '/suppliers',
      cta: 'Agregar proveedor',
      done: suppliers > 0,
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
      title: 'Tu primera cotización o venta',
      description: 'Mándale la cotización con su link: verás cuándo la abre y si quiere apartar. Al aceptar, conviértela en venta.',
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
