// Novedades de TravelFlow (sin dependencias de servidor: se usa en API y en UI).
//
// Para anunciar una version nueva, agrega una entrada AL INICIO de RELEASES con
// un `id` nuevo. Al publicar:
//  - todos los usuarios reciben una notificacion (campana + celular), una sola vez;
//  - al entrar ven la ventana "¿Qué hay de nuevo?".
// Las correcciones pequeñas no necesitan entrada: solo sale el aviso de
// "Hay una nueva versión" para recargar.

export type ReleaseIcon = 'leads' | 'quote' | 'whatsapp' | 'search' | 'rocket' | 'sparkles' | 'commissions';

export interface ReleaseItem {
  icon: ReleaseIcon;
  title: string;
  description: string;
  /** Donde verlo */
  href?: string;
  /** Solo se muestra a quien tiene acceso a este modulo */
  module?: string;
}

export interface Release {
  /** Unico y nunca se reutiliza (p. ej. '2026-12-prospectos') */
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  /** Texto corto de la notificacion */
  summary: string;
  items: ReleaseItem[];
}

export const RELEASES: Release[] = [
  {
    id: '2026-12-prospectos',
    date: '2026-12-08',
    title: 'Prospectos, cotización premium y más',
    summary: 'Prospectos, link de cotización con «Quiero apartar», seguimientos por WhatsApp y buscador Ctrl+K. Toca para ver todo.',
    items: [
      {
        icon: 'leads',
        title: 'Prospectos',
        description: 'Cada persona que pregunta por un viaje queda registrada: tablero por etapas, siguiente paso con fecha y línea de tiempo. Las consultas de tu página web llegan solas.',
        href: '/leads',
        module: 'prospectos',
      },
      {
        icon: 'quote',
        title: 'Link de cotización premium',
        description: 'En el detalle de la cotización, «Link para el cliente»: fotos, precio, plan de pagos y botones «Quiero apartar» y «Tengo dudas». Te avisamos cuando la abre.',
        href: '/quotations',
        module: 'cotizaciones',
      },
      {
        icon: 'whatsapp',
        title: 'Seguimientos por WhatsApp',
        description: '«Qué hago hoy» te dice a quién escribirle (quiere apartar, vio su cotización, cobros, viajes) con el mensaje listo. Los textos se editan en Configuración.',
        href: '/dashboard',
      },
      {
        icon: 'search',
        title: 'Buscador rápido (Ctrl+K)',
        description: 'Encuentra cualquier cliente, folio, prospecto, destino o proveedor desde cualquier pantalla, y crea ventas o cotizaciones en un paso.',
      },
      {
        icon: 'rocket',
        title: 'Configura tu agencia',
        description: 'Los administradores ven en el Dashboard los pasos que faltan para dejar lista la agencia.',
        href: '/dashboard',
        module: 'configuracion',
      },
    ],
  },
];

export const LATEST_RELEASE: Release | null = RELEASES[0] ?? null;
