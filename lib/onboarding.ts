import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';

// "Configura tu agencia": pasos para dejar lista una agencia nueva. Cada uno se
// palomea solo segun lo que ya existe en el sistema.

export type OnboardingStepId =
  | 'agency' | 'bank' | 'catalog' | 'supplier' | 'team' | 'commissions' | 'quote' | 'website'
  // "Tu primera venta" (agentes)
  | 'client' | 'quote-new' | 'quote-share' | 'sale';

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
      href: '/settings?s=dominio',
      cta: 'Ver opciones',
      done: !!tenant.customDomain || !!tenant.subdomain,
    },
  ];
}

const CELEBRATE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * "Tu primera venta": guia para quien no administra la agencia (agentes).
 * Cuenta solo lo que creo esa persona. Si ya vendia antes de que existiera
 * la guia no se muestra; si su primera venta es reciente, se festeja una vez.
 */
export async function getFirstSale(access: Access): Promise<OnboardingStep[] | null> {
  if (access.can('configuracion', 'edit')) return null;
  const canClients = access.can('clientes', 'create');
  const canQuotes = access.can('cotizaciones', 'create');
  const canSales = access.can('ventas', 'create');
  if (!canQuotes && !canSales) return null;

  const mine = { tenantId: access.tenantId, createdBy: access.userId };
  const firstSale = await prisma.booking.findFirst({ where: { ...mine, type: 'SALE' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
  if (firstSale && Date.now() - firstSale.createdAt.getTime() > CELEBRATE_MS) return null;

  const [clients, quotes, shared] = await Promise.all([
    prisma.client.count({ where: mine }),
    prisma.booking.count({ where: { ...mine, type: 'QUOTATION' } }),
    prisma.booking.count({ where: { ...mine, type: 'QUOTATION', shareToken: { not: null } } }),
  ]);
  const sold = !!firstSale;

  const steps: OnboardingStep[] = [];
  if (canClients) {
    steps.push({
      id: 'client',
      title: 'Agrega a tu cliente',
      description: 'Solo el nombre es obligatorio. También puedes crearlo con el botón + al cotizar.',
      href: '/clients/new',
      cta: 'Agregar cliente',
      done: clients > 0 || sold,
    });
  }
  if (canQuotes) {
    steps.push(
      {
        id: 'quote-new',
        title: 'Arma su cotización',
        description: 'Cliente, fechas, servicios y precio. Pilo te acompaña paso a paso la primera vez.',
        href: '/quotations/new?tour=quotations-new',
        cta: 'Cotizar',
        done: quotes > 0 || sold,
      },
      {
        id: 'quote-share',
        title: 'Mándale el link por WhatsApp',
        description: 'Abre la cotización y presiona “Link para el cliente”. Te avisamos cuando la abra y si quiere apartar.',
        href: '/quotations',
        cta: 'Ver cotizaciones',
        done: shared > 0 || sold,
      }
    );
  }
  if (canSales) {
    steps.push({
      id: 'sale',
      title: 'Cierra tu primera venta',
      description: canQuotes
        ? 'Cuando acepte, usa el botón 🛒 de la cotización para convertirla en venta sin capturar de nuevo.'
        : 'Captura la venta con su precio y forma de pago.',
      href: canQuotes ? '/quotations' : '/sales/new?tour=sales-new',
      cta: canQuotes ? 'Convertir en venta' : 'Nueva venta',
      done: sold,
    });
  }
  return steps.length ? steps : null;
}
