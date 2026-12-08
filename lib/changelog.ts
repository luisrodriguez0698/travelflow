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
  /** Boton para iniciar una guia de Pilo (id de lib/tours) */
  tour?: string;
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
    id: '2026-12-ayuda',
    date: '2026-12-08',
    title: 'El sistema te explica cada cosa',
    summary: 'Ayuda en cada pantalla: globos ⓘ que explican cada dato, errores en palabras claras y guardar un prospecto en Clientes sin cotizar. Toca para ver.',
    items: [
      {
        icon: 'sparkles',
        title: '¿Qué ves aquí?',
        description: 'La primera vez que entras a una pantalla, Pilo te explica para qué sirve y cómo usarla. ¿Lo cerraste? Pilo › «¿Qué ves aquí?».',
      },
      {
        icon: 'search',
        title: 'Los ⓘ te explican',
        description: 'Donde veas un ⓘ, pasa el mouse o tócalo: te dice qué significa ese dato. Están en el Inicio (cómo se calcula cada número), la venta, el prospecto, las deudas y al capturar ventas y cotizaciones.',
      },
      {
        icon: 'rocket',
        title: 'Configura tu agencia, paso a paso',
        description: 'La tarjeta del Inicio ahora incluye tus cuentas de banco y tus proveedores: sin ellos no se pueden registrar cobros ni pagos. Se palomea sola.',
        href: '/dashboard',
      },
      {
        icon: 'sparkles',
        title: 'Errores que sí se entienden',
        description: 'Si algo no se puede hacer, te decimos por qué y qué hacer: sin internet, sesión vencida o qué permiso te falta y a quién pedírselo.',
      },
      {
        icon: 'leads',
        title: '¿Te sirvió? y «Escríbenos una duda»',
        description: 'Al final de cada ayuda puedes votar 👍/👎 y escribir qué no quedó claro. También desde Pilo › «Escríbenos una duda». Le llega a quien administra la agencia.',
      },
      {
        icon: 'search',
        title: 'Equipo › Ayuda',
        description: 'Para administradores: qué ayudas usa tu equipo, cuáles no le sirvieron y las dudas que te escribió. Así sabes qué explicarles.',
        href: '/audit/help',
      },
      {
        icon: 'leads',
        title: 'Prospecto → Clientes',
        description: 'En el detalle del prospecto, menú ⋯ › «Guardar en Clientes», sin cotizar ni vender todavía. Si ya es cliente, verás «Ya es cliente ✓».',
        href: '/leads',
      },
    ],
  },
  {
    id: '2026-12-venta-centro',
    date: '2026-12-08',
    title: 'Menú nuevo y la venta, todo en un lugar',
    summary: 'Menú por tareas, venta con pestañas y botón Pagar a proveedores, tarjetas al pasar el mouse y emojis bien en WhatsApp Web. Toca para ver.',
    items: [
      {
        icon: 'rocket',
        title: 'Menú más corto, por tareas',
        description: 'Vender, Dinero y Agencia. Las páginas relacionadas ahora son pestañas (Ventas · Torre de control · Metas…), y Pilo te enseña dónde quedó cada cosa.',
        tour: 'nav',
      },
      {
        icon: 'search',
        title: 'Cada cosa con su color',
        description: 'Venta azul, cotización morada, cliente verde, proveedor naranja. Pasa el mouse por un nombre o folio y ve su tarjeta sin abrir nada.',
      },
      {
        icon: 'sparkles',
        title: 'Pestañas en la venta',
        description: 'Resumen, Cobros, Proveedores, Documentos e Historial: entres por donde entres, todo lo de la venta está ahí.',
        href: '/sales',
        module: 'ventas',
      },
      {
        icon: 'commissions',
        title: 'Paga al proveedor desde la venta',
        description: 'En la pestaña Proveedores ves cuánto le debes a cada uno por esa venta, sus pagos y el botón Pagar, sin ir a Deudas.',
        href: '/sales',
        module: 'ventas',
      },
      {
        icon: 'leads',
        title: 'Todo relacionado a un clic',
        description: 'Arriba de la venta: cliente, prospecto, WhatsApp, saldo y proveedores. Y el botón Editar ya está en el detalle.',
        href: '/sales',
        module: 'ventas',
      },
      {
        icon: 'sparkles',
        title: 'Ya no te pierdes',
        description: 'Arriba ves el camino que seguiste (Deudas › Proveedor › Venta) y la flecha te regresa a donde estabas. En Deudas y el calendario, la venta se abre en un panel lateral sin salir de la pantalla.',
      },
      {
        icon: 'whatsapp',
        title: 'Emojis bien en la computadora',
        description: 'En computadora los mensajes se abren en WhatsApp Web, para que los emojis no lleguen como «�». Puedes cambiarlo en Mi perfil.',
        href: '/profile',
      },
    ],
  },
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
