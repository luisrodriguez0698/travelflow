// "Identidad" de cada cosa del sistema: el mismo icono y color en todas partes,
// para reconocer de un vistazo que es (sin leer).
//   Venta = carrito azul · Cotizacion = hoja morada · Cliente = persona verde azulado
//   Proveedor = camion naranja · Prospecto = persona+ celeste

import { FileText, ShoppingCart, Truck, User, UserPlus, type LucideIcon } from 'lucide-react';

export type EntityKind = 'sale' | 'quote' | 'client' | 'supplier' | 'lead';

export interface EntityIdentity {
  label: string;
  icon: LucideIcon;
  /** Fondo suave + color del icono (insignias, encabezados) */
  chip: string;
  /** Color de texto para links */
  text: string;
  /** Borde de acento (tarjetas de vista previa) */
  accent: string;
  href: (id: string) => string;
}

export const ENTITY: Record<EntityKind, EntityIdentity> = {
  sale: {
    label: 'Venta',
    icon: ShoppingCart,
    chip: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    text: 'text-blue-700 dark:text-blue-300',
    accent: 'border-t-blue-500',
    href: (id) => `/sales/${id}`,
  },
  quote: {
    label: 'Cotización',
    icon: FileText,
    chip: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    text: 'text-violet-700 dark:text-violet-300',
    accent: 'border-t-violet-500',
    href: (id) => `/quotations/${id}`,
  },
  client: {
    label: 'Cliente',
    icon: User,
    chip: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
    text: 'text-teal-700 dark:text-teal-300',
    accent: 'border-t-teal-500',
    href: (id) => `/clients/${id}`,
  },
  supplier: {
    label: 'Proveedor',
    icon: Truck,
    chip: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
    text: 'text-orange-700 dark:text-orange-300',
    accent: 'border-t-orange-500',
    href: (id) => `/suppliers/debts?proveedor=${encodeURIComponent(id)}`,
  },
  lead: {
    label: 'Prospecto',
    icon: UserPlus,
    chip: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    text: 'text-sky-700 dark:text-sky-300',
    accent: 'border-t-sky-500',
    href: (id) => `/leads?id=${encodeURIComponent(id)}`,
  },
};
