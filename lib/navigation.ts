// Menu del sistema, ordenado por TAREA (que quiero hacer) y no por tabla.
// Fuente unica para: menu lateral, pestañas de seccion, migas de pan,
// buscador (Ctrl+K) y las guias de Pilo.
//
// Un apartado puede tener pestañas (`tabs`): en el menu aparece una sola vez y,
// dentro, las pestañas llevan a sus paginas (p. ej. Ventas · Torre de control · Metas).

import {
  CalendarClock,
  CalendarDays,
  FileText,
  FolderKanban,
  HandCoins,
  Palmtree,
  History,
  Inbox,
  PlugZap,
  LifeBuoy,
  Hotel,
  Landmark,
  LayoutDashboard,
  LayoutTemplate,
  MapPin,
  Megaphone,
  Send,
  Zap,
  PartyPopper,
  Plane,
  Radar,
  ReceiptText,
  Settings,
  ShoppingCart,
  Target,
  Ticket,
  TrendingUp,
  Truck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Banknote,
  type LucideIcon,
} from 'lucide-react';

export interface NavTab {
  title: string;
  href: string;
  icon: LucideIcon;
  module?: string; // sin modulo = visible para todos
}

export interface MenuItem {
  title: string;
  icon: LucideIcon;
  /** Pagina principal (si no se puede ver, se usa la primera pestaña visible) */
  href: string;
  module?: string;
  /** Pestañas de la seccion */
  tabs?: NavTab[];
  /** Texto corto para el buscador y Pilo */
  hint?: string;
}

export interface MenuGroup {
  label?: string;
  /** Para que sirve el grupo (Pilo y el recorrido general) */
  description?: string;
  items: MenuItem[];
}

export const menuGroups: MenuGroup[] = [
  {
    items: [
      { title: 'Inicio', icon: LayoutDashboard, href: '/dashboard', module: 'dashboard', hint: 'Qué hago hoy, indicadores y metas' },
      // Sin modulo: la agenda es de todo el equipo (cada capa respeta sus permisos)
      { title: 'Agenda', icon: CalendarClock, href: '/agenda', hint: 'Reuniones, cumpleaños, feriados y fechas importantes' },
    ],
  },
  {
    label: 'Vender',
    description: 'Del primer mensaje a la venta: <b>prospectos</b>, <b>cotizaciones</b>, <b>ventas</b> y <b>clientes</b>.',
    items: [
      { title: 'Prospectos', icon: UserPlus, href: '/leads', module: 'prospectos', hint: 'Quién preguntó por un viaje' },
      {
        title: 'Bandeja',
        icon: Inbox,
        href: '/bandeja',
        module: 'prospectos',
        hint: 'WhatsApp, Facebook e Instagram en un tablero',
        tabs: [
          { title: 'Chats', href: '/bandeja', icon: Inbox, module: 'prospectos' },
          { title: 'Conexiones', href: '/bandeja/conexiones', icon: PlugZap, module: 'prospectos' },
        ],
      },
      {
        title: 'Campañas',
        icon: Send,
        href: '/campanas',
        module: 'campanas',
        hint: 'Promociones por WhatsApp a clientes y prospectos',
        tabs: [
          { title: 'Campañas', href: '/campanas', icon: Send, module: 'campanas' },
          { title: 'Plantillas', href: '/campanas/plantillas', icon: FileText, module: 'campanas' },
          { title: 'Automáticas', href: '/campanas/automaticas', icon: Zap, module: 'campanas' },
          { title: 'Resultados', href: '/campanas/resultados', icon: TrendingUp, module: 'campanas' },
        ],
      },
      {
        title: 'Cotizaciones',
        icon: FileText,
        href: '/quotations',
        module: 'cotizaciones',
        hint: 'Propuestas y plantillas de paquetes',
        tabs: [
          { title: 'Cotizaciones', href: '/quotations', icon: FileText, module: 'cotizaciones' },
          { title: 'Plantillas', href: '/templates', icon: LayoutTemplate },
        ],
      },
      {
        title: 'Ventas',
        icon: ShoppingCart,
        href: '/sales',
        module: 'ventas',
        hint: 'Ventas, cobranza, metas y calendario',
        tabs: [
          { title: 'Ventas', href: '/sales', icon: ShoppingCart, module: 'ventas' },
          { title: 'Torre de control', href: '/sales/tower', icon: Radar, module: 'ventas' },
          { title: 'Metas', href: '/sales/goals', icon: Target, module: 'ventas' },
          { title: 'Márgenes', href: '/sales/margins', icon: TrendingUp, module: 'ventas' },
          { title: 'Calendario', href: '/calendar', icon: CalendarDays, module: 'ventas' },
        ],
      },
      { title: 'Clientes', icon: Users, href: '/clients', module: 'clientes', hint: 'Tus clientes y sus viajes' },
    ],
  },
  {
    label: 'Dinero',
    description: 'Lo que <b>debes a proveedores</b>, tus <b>cuentas</b> y los <b>gastos fijos</b>.',
    items: [
      {
        title: 'Proveedores',
        icon: Truck,
        href: '/suppliers/debts',
        module: 'proveedores',
        hint: 'Lo que les debes y su directorio',
        tabs: [
          { title: 'Lo que debo', href: '/suppliers/debts', icon: Wallet, module: 'proveedores' },
          { title: 'Directorio', href: '/suppliers', icon: Truck, module: 'proveedores' },
        ],
      },
      { title: 'Bancos', icon: Landmark, href: '/banks', module: 'bancos', hint: 'Cuentas, ingresos y egresos' },
      { title: 'Efectivo', icon: Banknote, href: '/efectivo', module: 'ventas', hint: 'Cajas de efectivo y cortes' },
      { title: 'Gastos fijos', icon: ReceiptText, href: '/expenses', module: 'gastos', hint: 'Renta, luz, internet…' },
    ],
  },
  {
    label: 'Agencia',
    description: 'Tu <b>catálogo</b> (destinos, hoteles, servicios), <b>rifas y eventos</b>, tu <b>equipo</b> (vacaciones, permisos y comisiones) y la <b>configuración</b>.',
    items: [
      {
        title: 'Catálogo',
        icon: FolderKanban,
        href: '/destinations',
        hint: 'Destinos, hoteles, servicios y temporadas',
        tabs: [
          { title: 'Destinos', href: '/destinations', icon: MapPin, module: 'destinos' },
          { title: 'Hoteles', href: '/hotels', icon: Hotel, module: 'destinos' },
          { title: 'Servicios', href: '/services', icon: Plane, module: 'destinos' },
          { title: 'Temporadas', href: '/seasons', icon: CalendarDays, module: 'temporadas' },
        ],
      },
      {
        title: 'Rifas y eventos',
        icon: Megaphone,
        href: '/raffles',
        hint: 'Rifas para clientes y eventos con invitación',
        tabs: [
          { title: 'Rifas', href: '/raffles', icon: Ticket, module: 'rifas' },
          { title: 'Eventos', href: '/events', icon: PartyPopper, module: 'eventos' },
        ],
      },
      {
        title: 'Equipo',
        icon: UserCog,
        href: '/users',
        module: 'usuarios',
        hint: 'Usuarios, vacaciones y permisos, comisiones y bitácora',
        tabs: [
          { title: 'Usuarios', href: '/users', icon: UserCog, module: 'usuarios' },
          // Sin modulo: todos piden sus dias (quien aprueba lo decide la API)
          { title: 'Vacaciones y permisos', href: '/team/absences', icon: Palmtree },
          { title: 'Comisiones', href: '/commissions', icon: HandCoins, module: 'comisiones' },
          { title: 'Bitácora', href: '/audit', icon: History, module: 'usuarios' },
          { title: 'Ayuda', href: '/audit/help', icon: LifeBuoy, module: 'usuarios' },
        ],
      },
      { title: 'Configuración', icon: Settings, href: '/settings', module: 'configuracion', hint: 'Datos de la agencia, web y mensajes' },
    ],
  },
];

type CanFn = (module: string) => boolean;

/** Pestañas que esta persona puede ver. */
export function visibleTabs(item: MenuItem, can: CanFn): NavTab[] {
  return (item.tabs ?? []).filter((t) => !t.module || can(t.module));
}

/**
 * El apartado tal como lo ve esta persona (null = no tiene acceso a nada de el).
 * Con pestañas: se ve si puede ver alguna, y lleva a la primera que puede ver.
 */
export function visibleItem(item: MenuItem, can: CanFn): (MenuItem & { href: string }) | null {
  if (!item.tabs) return !item.module || can(item.module) ? item : null;
  const tabs = visibleTabs(item, can);
  if (!tabs.length) return null;
  return { ...item, href: tabs.some((t) => t.href === item.href) ? item.href : tabs[0].href };
}

export function visibleGroups(can: CanFn): MenuGroup[] {
  return menuGroups
    .map((g) => ({ ...g, items: g.items.map((i) => visibleItem(i, can)).filter((i): i is MenuItem => !!i) }))
    .filter((g) => g.items.length > 0);
}

export interface NavDestination {
  title: string;
  href: string;
  icon: LucideIcon;
  module?: string;
  group?: string;
  /** Apartado del menu al que pertenece (p. ej. "Ventas" para Metas) */
  parent: MenuItem;
}

/** Todas las paginas del menu (apartados y pestañas), sin repetir. */
export const NAV_DESTINATIONS: NavDestination[] = (() => {
  const out: NavDestination[] = [];
  const seen = new Set<string>();
  for (const g of menuGroups) {
    for (const item of g.items) {
      const pages = item.tabs ?? [{ title: item.title, href: item.href, icon: item.icon, module: item.module }];
      for (const p of pages) {
        if (seen.has(p.href)) continue;
        seen.add(p.href);
        out.push({ title: p.title, href: p.href, icon: p.icon, module: p.module, group: g.label, parent: item });
      }
    }
  }
  return out;
})();

const matchLen = (pathname: string, href: string) => (pathname === href || pathname.startsWith(href + '/') ? href.length : -1);

/** Pagina del menu que corresponde a una ruta (la mas especifica). */
export function destinationFor(pathname: string): NavDestination | undefined {
  let best: NavDestination | undefined;
  let bestLen = -1;
  for (const d of NAV_DESTINATIONS) {
    const len = matchLen(pathname, d.href);
    if (len > bestLen) {
      best = d;
      bestLen = len;
    }
  }
  return best;
}

/** Apartado con pestañas cuya pestaña es EXACTAMENTE esta pagina (no en detalles). */
export function sectionFor(pathname: string): MenuItem | undefined {
  return menuGroups.flatMap((g) => g.items).find((i) => i.tabs?.some((t) => t.href === pathname));
}

/** Grupo del menu de una ruta (para ordenar las guias de Pilo). */
export function groupLabelFor(pathname: string): string | undefined {
  return destinationFor(pathname)?.group;
}
