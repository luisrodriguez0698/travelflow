import { menuGroups } from './navigation';

// Guias paso a paso (driver.js). Cada paso apunta a un elemento marcado con
// data-tour="<element>". Si el elemento no existe o no esta visible (sin
// permiso, version movil, lista vacia) el paso se omite automaticamente.
// Los pasos sin `element` se muestran centrados.

export interface TourStep {
  element?: string;
  title: string;
  description: string;
}

export interface TourDef {
  id: string;
  title: string;
  /** Pagina donde corre el tour. */
  path: string;
  /** Tambien corre en estas paginas (p. ej. el detalle de cualquier venta). */
  match?: RegExp;
  /** false = solo como "Guía de esta sección" (no en la lista de guías). */
  listed?: boolean;
  /** Permiso necesario para ver la pagina (sin permiso, no se ofrece). */
  module?: string;
  /** Corre sola la primera vez que la persona entra a la pagina. */
  autoStart?: boolean;
  steps: TourStep[];
}

// Grupos del menu (se arman de lib/navigation: si el menu cambia, Pilo tambien)
const MENU_STEPS: TourStep[] = menuGroups
  .filter((g) => g.label && g.description)
  .map((g) => ({ element: `nav-group-${g.label}`, title: g.label!, description: g.description! }));

const NAV_TIPS =
  'Así te orientas:<br>• Los apartados con varias páginas muestran <b>pestañas</b> arriba (p. ej. Ventas · Torre de control · Metas).<br>• Arriba ves el <b>camino</b> que seguiste (Deudas › Proveedor › Venta) y la flecha ← te <b>regresa a donde estabas</b>.<br>• Cada cosa tiene su color: <b>venta azul</b>, <b>cotización morada</b>, <b>cliente verde</b>, <b>proveedor naranja</b>. Pasa el mouse por un nombre o folio para ver su <b>tarjeta</b>.<br>• ¿No encuentras algo? <b>Ctrl+K</b> y escribe.';

const historyTip =
  'El círculo con iniciales es <b>quién lo creó</b>. Haz clic en él para ver el <b>historial</b>: quién lo modificó, qué cambió y cuándo.';

export const GENERAL_TOUR: TourDef = {
  id: 'general',
  title: 'Recorrido general del sistema',
  path: '/dashboard',
  steps: [
    {
      title: '¡Bienvenido a NIIX! ✈️',
      description:
        'Te mostramos en un minuto dónde está cada cosa. Puedes salir cuando quieras con <b>Esc</b> y repetirlo desde el botón <b>?</b> de arriba.',
    },
    ...MENU_STEPS,
    {
      title: 'Nunca te pierdes 🧭',
      description: NAV_TIPS,
    },
    { element: 'dash-metrics', title: 'Indicadores', description: 'Ventas del mes, clientes activos y pagos por cobrar de un vistazo.' },
    {
      element: 'dash-chart',
      title: 'Ventas por mes',
      description: 'Lo que vendiste y tu <b>ganancia</b> mes a mes. Pasa el mouse por una barra para ver el detalle, cambia entre <b>6 y 12 meses</b> o ábrelo como <b>tabla</b>.',
    },
    {
      element: 'dash-activity',
      title: 'Pagos y ventas recientes',
      description: 'Abonos <b>por vencer</b> o <b>vencidos</b> y las últimas ventas registradas.',
    },
    {
      element: 'navbar-search',
      title: 'Buscar (Ctrl+K)',
      description: 'Encuentra cualquier cliente, folio, prospecto, destino o proveedor desde cualquier pantalla. También crea ventas o cotizaciones y salta a cualquier módulo. Atajo: <b>Ctrl+K</b> (⌘K en Mac).',
    },
    { element: 'navbar-calendar', title: 'Agenda', description: 'Reuniones con link, cumpleaños de clientes y equipo, feriados y fechas importantes.' },
    { element: 'navbar-trips', title: 'Viajes en curso', description: 'Quién está viajando hoy y quién sale pronto.' },
    { element: 'navbar-notifications', title: 'Notificaciones', description: 'Avisos de pagos a proveedores y fechas límite.' },
    { element: 'navbar-theme', title: 'Modo claro / oscuro', description: 'Cambia el tema a tu gusto.' },
    {
      element: 'navbar-user',
      title: 'Tu cuenta',
      description: 'En <b>Mi perfil</b> cambias tu nombre, correo o contraseña, instalas la app y activas las <b>notificaciones</b> y el sonido de avisos.',
    },
    {
      element: 'navbar-help',
      title: '¿Se te olvidó algo?',
      description: 'Aquí encuentras la <b>guía de cada apartado</b> paso a paso, cuando la necesites.',
    },
  ],
};

/** Para quien ya conoce el sistema: como moverse con el menu nuevo. */
export const NAV_TOUR: TourDef = {
  id: 'nav',
  title: 'Cómo moverte por NIIX',
  path: '/dashboard',
  listed: false,
  steps: [
    {
      title: 'El menú ahora va por tareas ✈️',
      description: 'Lo agrupamos por <b>lo que quieres hacer</b> y quedó más corto. Nada se borró: algunas páginas ahora son <b>pestañas</b> dentro de su apartado.',
    },
    ...MENU_STEPS,
    {
      title: '¿Dónde quedó…?',
      description:
        '<b>Metas, Torre de control, Márgenes y Calendario</b> → pestañas de <b>Ventas</b>.<br><b>Plantillas</b> → pestaña de <b>Cotizaciones</b>.<br><b>Deudas</b> → <b>Proveedores › Lo que debo</b>.<br><b>Destinos, Hoteles, Servicios y Temporadas</b> → <b>Catálogo</b>.<br><b>Rifas y Eventos</b> → <b>Rifas y eventos</b>.<br><b>Usuarios y Bitácora</b> → <b>Equipo</b>.',
    },
    { title: 'Nunca te pierdes 🧭', description: NAV_TIPS },
    {
      element: 'navbar-search',
      title: 'Atajo: Ctrl+K',
      description: 'Escribe el nombre de una página, un cliente o un folio y llegas directo. También desde Pilo › <b>¿Dónde está…?</b>',
    },
    { element: 'navbar-help', title: 'Pilo te guía', description: 'En cada pantalla, <b>Guía de esta sección</b> te explica cómo usarla.' },
  ],
};

export const SECTION_TOURS: TourDef[] = [
  {
    id: 'dashboard',
    title: 'Inicio (Dashboard)',
    path: '/dashboard',
    module: 'dashboard',
    steps: [
      {
        element: 'dash-onboarding',
        title: 'Configura tu agencia',
        description: 'Los pasos para dejar lista tu agencia. Se palomean solos conforme avanzas; puedes contraerla u ocultarla. Solo la ven los administradores.',
      },
      {
        element: 'dash-today',
        title: 'Qué hago hoy',
        description:
          'Tu lista del día: a quién <b>cobrar</b>, a qué proveedor <b>pagar</b>, quién <b>quiere apartar</b> o está viendo su cotización, a quién no le has dado seguimiento y quién viaja pronto o ya regresó (para pedirle reseña). Cada una trae su botón de <b>WhatsApp</b> con el mensaje listo: al enviarlo se palomea sola y queda registrado.',
      },
      {
        element: 'dash-metrics',
        title: 'Indicadores del mes',
        description: 'Ventas, clientes activos y pagos pendientes. La flecha compara contra el <b>mismo tramo del mes pasado</b> (por ejemplo, del 1 al 24).',
      },
      {
        element: 'dash-cockpit',
        title: 'Cabina de vuelo',
        description: 'Cuánto llevas de tu <b>meta</b>, tu <b>margen</b> y cómo va la <b>cobranza</b> del mes. Si no hay meta, se sugiere tu promedio de 3 meses.',
      },
      {
        element: 'dash-net',
        title: 'Utilidad neta',
        description: 'Lo que <b>te queda</b> del mes: ganancia de ventas menos gastos fijos, comisiones y gastos varios capturados en Bancos.',
      },
      {
        element: 'dash-chart',
        title: 'Ventas por mes',
        description: 'Lo vendido y la ganancia de cada mes. La línea punteada es el <b>año pasado</b>; pasa el mouse para ver si vas arriba o abajo.',
      },
      {
        element: 'dash-customize',
        title: 'Análisis del negocio',
        description: 'Cobranza por semana, ranking de agentes, destinos top, embudo de cotizaciones y más. Con <b>Personalizar</b> ocultas o reordenas las secciones a tu gusto.',
      },
      { element: 'dash-activity', title: 'Lo urgente', description: 'Abonos vencidos o por vencer. Si son muchos, ábrelos todos en la <b>Torre de control</b>.' },
    ],
  },
  {
    id: 'sales',
    title: 'Ventas',
    path: '/sales',
    module: 'ventas',
    steps: [
      { element: 'page-action', title: 'Registrar una venta', description: 'Crea una venta nueva: cliente, fechas, precio, forma de pago y servicios del paquete.' },
      { element: 'page-filters', title: 'Buscar', description: 'Encuentra una venta por <b>folio</b>. Arriba puedes filtrar por <b>rango de fechas</b> y <b>cliente</b>.' },
      {
        element: 'page-list',
        title: 'Tus ventas',
        description: `Con 👁 entras a la venta (cobros, proveedores, documentos); con ✏️ la editas. Pasa el mouse por el <b>folio</b> o el <b>cliente</b> para ver su tarjeta sin abrir nada. ${historyTip}`,
      },
      {
        element: 'section-tabs',
        title: 'Todo lo de ventas',
        description: '<b>Torre de control</b> para cobrar, <b>Metas</b> del equipo, <b>Márgenes</b> y el <b>Calendario</b> de salidas, en pestañas.',
      },
    ],
  },
  {
    id: 'sale-detail',
    title: 'Detalle de una venta',
    path: '/sales',
    match: /^\/sales\/(?!new$|goals$|margins$|tower$)[^/]+$/,
    listed: false,
    module: 'ventas',
    steps: [
      {
        element: 'sale-header',
        title: 'La venta, todo en un lugar',
        description: 'Arriba: de quién es, a dónde viaja, si ya está <b>liquidada</b> y quién la vendió. Desde aquí la <b>editas</b>, mandas el <b>link al cliente</b> o descargas su <b>estado de cuenta</b>.',
      },
      {
        element: 'breadcrumbs',
        title: 'De dónde vienes',
        description: 'El camino que seguiste para llegar. Toca cualquier paso, o la flecha ←, para <b>regresar a donde estabas</b>.',
      },
      {
        element: 'sale-related',
        title: 'Relacionado',
        description: 'A un clic: el <b>cliente</b>, el <b>prospecto</b> de donde salió, su <b>WhatsApp</b>, el <b>saldo</b> y lo que <b>debes a proveedores</b>.',
      },
      {
        element: 'sale-tabs',
        title: 'Pestañas',
        description:
          '<b>Resumen</b>: el viaje y cómo va el dinero.<br><b>Cobros</b>: plan de pagos y <b>Registrar abono</b>.<br><b>Proveedores</b>: cuánto le debes a cada uno y <b>Pagar</b> ahí mismo.<br><b>Documentos</b>: PDF, link y reservaciones.<br><b>Historial</b>: quién cambió qué.',
      },
    ],
  },
  {
    id: 'calendar',
    title: 'Calendario',
    path: '/calendar',
    module: 'ventas',
    steps: [
      { title: 'Calendario de viajes', description: 'Las salidas y regresos de tus clientes, por mes, semana o día.' },
      {
        title: 'Vistazo rápido',
        description: 'Toca un viaje y se abre su <b>panel a la derecha</b>: cliente, saldo, proveedores y botones para pagar o abrir la venta, <b>sin salir del calendario</b>.',
      },
    ],
  },
  {
    id: 'sales-new',
    title: 'Crear una venta',
    path: '/sales/new',
    module: 'ventas',
    autoStart: true,
    steps: [
      { title: 'Vamos a capturar una venta ✈️', description: 'Soy Pilo y te acompaño. Son <b>4 pasos</b>; puedes cerrar la guía cuando quieras y volver a abrirla desde mí (el avioncito de arriba).' },
      { title: 'Lo obligatorio lleva *', description: 'Solo el <b>cliente</b>, el <b>precio</b> y el <b>tipo de pago</b> son obligatorios (<b style="color:#ef4444">*</b>). Servicios, fechas y notas son opcionales. Cada paso se marca con ✓ cuando está listo.' },
      { element: 'form-client', title: '1. Cliente y viaje', description: 'Elige al cliente. ¿Es nuevo? Créalo ahí mismo con <b>Nuevo</b> sin salir de la venta. Las fechas son opcionales y te digo cuántas noches son.' },
      {
        element: 'form-services',
        title: '2. Servicios del paquete (opcional)',
        description: 'Agrega <b>habitaciones</b>, <b>vuelos</b>, <b>tours</b> y <b>transporte</b>. Puedes tomarlos del catálogo; el costo y el precio se suman solos.',
      },
      {
        element: 'form-pricing',
        title: '3. Precio y cobro',
        description: 'Escribe el precio y elige <b>Contado</b> o <b>Crédito</b>. Con crédito defines anticipo, número de pagos y frecuencia. A la derecha (o abajo en celular) ves el <b>total y tu ganancia</b> en vivo, con el botón <b>Crear venta</b> siempre a la mano.',
      },
      {
        element: 'form-actions',
        title: '4. Plantillas',
        description: 'En <b>Plantillas</b> cargas un paquete ya armado o guardas este para la próxima vez.',
      },
    ],
  },
  {
    id: 'quotations',
    title: 'Cotizaciones',
    path: '/quotations',
    module: 'cotizaciones',
    steps: [
      { element: 'page-action', title: 'Nueva cotización', description: 'Arma una propuesta para el cliente y descárgala en PDF.' },
      { element: 'page-filters', title: 'Buscar', description: 'Busca por folio o filtra por fechas, cliente, destino o proveedor.' },
      {
        element: 'page-list',
        title: 'Convertir en venta',
        description: `Cuando el cliente acepte, usa el botón 🛒 para <b>convertirla en venta</b> sin volver a capturar nada. ${historyTip}`,
      },
      {
        element: 'page-list',
        title: 'Link para el cliente',
        description:
          'Abre una cotización y presiona <b>Link para el cliente</b>: se la mandas por WhatsApp como una página con fotos, precio y plan de pagos (nunca muestra costos). Te avisamos cuando la abre y si presiona <b>Quiero apartar</b>.',
      },
      { element: 'section-tabs', title: 'Plantillas', description: 'Tus paquetes armados están en la pestaña <b>Plantillas</b>, junto a tus cotizaciones.' },
    ],
  },
  {
    id: 'quotations-new',
    title: 'Crear una cotización',
    path: '/quotations/new',
    module: 'cotizaciones',
    autoStart: true,
    steps: [
      { title: 'Tu cotización en 4 pasos ✈️', description: 'Soy Pilo y te acompaño. Así se empieza casi toda venta: <b>cotizas</b>, le mandas el <b>link</b> al cliente y cuando acepta la <b>conviertes en venta</b>.' },
      { title: 'Lo obligatorio lleva *', description: 'Los campos con <b style="color:#ef4444">*</b> rojo son obligatorios. Si falta alguno al guardar, se marca en rojo y te llevo directo a él.' },
      { element: 'form-client', title: '1. Cliente y fechas', description: 'Elige al cliente. ¿Es nuevo? Créalo ahí mismo con <b>+</b>. Las fechas pueden ser tentativas.' },
      { element: 'form-services', title: '2. Servicios', description: 'Agrega lo que incluye el paquete: habitaciones, vuelos, tours, transporte. Puedes tomarlo del catálogo para no capturar todo.' },
      { element: 'form-pricing', title: '3. Precio', description: 'El precio que le ofreces al cliente. Verás tu ganancia estimada (el cliente nunca ve tus costos).' },
      { element: 'form-actions', title: '4. Guardar', description: 'Crea la cotización. Después, dentro de ella, presiona <b>Link para el cliente</b> y mándasela por WhatsApp. Abajo puedes poner su <b>fecha de vigencia</b>.' },
    ],
  },
  {
    id: 'clients',
    title: 'Clientes',
    path: '/clients',
    module: 'clientes',
    steps: [
      { element: 'page-action', title: 'Nuevo cliente', description: 'Registra nombre, teléfono, correo y documentos (INE, pasaporte, CURP).' },
      { element: 'page-filters', title: 'Buscar', description: 'Por nombre, correo o teléfono.' },
      {
        element: 'page-list',
        title: 'Tus clientes',
        description: `Pasa el mouse por un nombre: verás cuánto ha comprado, cuánto debe y su próximo viaje. Clic para entrar. ${historyTip}`,
      },
    ],
  },
  {
    id: 'destinations',
    title: 'Destinos',
    path: '/destinations',
    module: 'destinos',
    steps: [
      { element: 'page-action', title: 'Nuevo destino', description: 'Ej. Cancún, Europa. Los hoteles se organizan por destino.' },
      { element: 'page-filters', title: 'Buscar', description: 'Encuentra un destino por nombre.' },
      { element: 'page-list', title: 'Destinos', description: historyTip },
    ],
  },
  {
    id: 'hotels',
    title: 'Hoteles',
    path: '/hotels',
    module: 'destinos',
    steps: [
      { element: 'page-action', title: 'Nuevo hotel', description: 'Captura plan, tipo de habitación, check-in/out, qué incluye y fotos. Luego lo eliges al vender sin volver a escribirlo.' },
      { element: 'page-filters', title: 'Buscar', description: 'Por nombre o plan.' },
      { element: 'page-list', title: 'Hoteles', description: `Desde aquí también descargas el flyer del hotel. ${historyTip}` },
    ],
  },
  {
    id: 'services',
    title: 'Servicios (vuelos, tours, transporte)',
    path: '/services',
    module: 'destinos',
    steps: [
      { element: 'page-tabs', title: 'Tipos de servicio', description: 'Cambia entre <b>Vuelos</b>, <b>Tours</b> y <b>Transporte</b>.' },
      { element: 'page-action', title: 'Agregar al catálogo', description: 'Captura los datos fijos, el costo neto y el proveedor (opcional).' },
      {
        element: 'page-list',
        title: 'Usarlos al vender',
        description: 'En una venta o cotización, al agregar vuelo/tour/transporte elige <b>“Del catálogo”</b>: se llenan todos los datos y solo ajustas el costo.',
      },
    ],
  },
  {
    id: 'seasons',
    title: 'Temporadas',
    path: '/seasons',
    module: 'temporadas',
    steps: [
      { element: 'page-action', title: 'Nueva temporada', description: 'Ej. Semana Santa, Verano. Cada una tiene un color para identificarla.' },
      { element: 'page-list', title: 'Temporadas', description: 'Asígnalas a tus destinos para organizar las salidas.' },
    ],
  },
  {
    id: 'templates',
    title: 'Plantillas',
    path: '/templates',
    steps: [
      { element: 'page-action', title: 'Nueva plantilla', description: 'Un paquete armado (servicios, precio y notas) para reutilizar.' },
      {
        element: 'page-list',
        title: 'Usar una plantilla',
        description: 'Con <b>Crear venta</b> o <b>Crear cotización</b> se abre el formulario ya lleno; solo eliges cliente y fechas.',
      },
    ],
  },
  {
    id: 'raffles',
    title: 'Rifas',
    path: '/raffles',
    module: 'rifas',
    steps: [
      { element: 'page-action', title: 'Nueva rifa', description: 'Define premios, quién gana (el 1°, el N-ésimo o el último en quedar) y el estilo: tómbola, tragamonedas o ruleta.' },
      {
        element: 'page-list',
        title: 'Participantes y sorteo',
        description: 'En <b>Participantes</b> agregas clientes o cualquier persona con sus boletos. En <b>Sorteo</b> se sacan uno a uno, con animación y sonido.',
      },
    ],
  },
  {
    id: 'events',
    title: 'Eventos',
    path: '/events',
    module: 'eventos',
    steps: [
      { element: 'page-action', title: 'Nuevo evento', description: 'Aniversarios, posadas, lanzamientos… con fecha, lugar y la dirección de su invitación virtual.' },
      {
        element: 'page-list',
        title: 'Invitados y entrada',
        description: 'Agrega invitados por proveedor, mándales su invitación por WhatsApp y el día del evento <b>escanea su QR</b> en la entrada.',
      },
    ],
  },
  {
    id: 'expenses',
    title: 'Gastos fijos',
    path: '/expenses',
    module: 'gastos',
    steps: [
      { element: 'page-action', title: 'Nuevo gasto', description: 'Luz, agua, renta, internet… eliges el tipo, el monto, cada cuándo se paga y cuántos días antes quieres el aviso.' },
      { element: 'page-list', title: 'Pagar y recordatorios', description: 'Te avisamos en la campana y en el celular antes de que venza. Con <b>Pagar</b> se descuenta de la cuenta y pasa al siguiente vencimiento.' },
    ],
  },
  {
    id: 'leads',
    title: 'Prospectos',
    path: '/leads',
    module: 'prospectos',
    steps: [
      {
        title: 'Prospectos: de la consulta a la venta 🎯',
        description:
          'Aquí queda cada persona que pregunta por un viaje, <b>aunque todavía no compre</b>. Así nadie se queda sin respuesta y sabes cuántas consultas se convierten en venta.',
      },
      {
        element: 'page-summary',
        title: 'Tu día en 4 números',
        description:
          '<b>Abiertos</b>: los que siguen en seguimiento. <b>Nuevos sin contactar</b>: escríbeles pronto. <b>Seguimientos atrasados</b>: a quién le debías un mensaje. <b>Cierre del mes</b>: de los que se cerraron este mes, cuántos compraron.',
      },
      {
        element: 'leads-new',
        title: 'Agrega un prospecto',
        description: 'Con nombre y WhatsApp basta. Ponle un <b>siguiente paso</b> con fecha (p. ej. «mandar cotización mañana») y te aparecerá en <b>Qué hago hoy</b> del Dashboard.',
      },
      {
        element: 'leads-board',
        title: 'Las etapas',
        description:
          '<b>Nuevo → Contactado → Cotizado → Por apartar → Vendido</b> (o <b>Perdido</b>). Arrastra la tarjeta de una columna a otra, o usa los tres puntos ⋮. Al marcar <b>Perdido</b> se pide el motivo, para saber en qué mejorar.',
      },
      {
        title: 'Se mueve solo',
        description:
          'Desde el prospecto, <b>Cotizar</b> abre la cotización con su cliente listo y el prospecto pasa a <b>Cotizado</b>. Cuando esa cotización se convierte en venta (o registras la venta desde el prospecto) pasa a <b>Vendido</b>. Si le escribes por WhatsApp desde aquí, pasa a <b>Contactado</b>.',
      },
      {
        title: 'Tu página web',
        description:
          'Quien pide cotización en tu página web entra solo como <b>Nuevo</b>, con su destino, fechas y personas, y te llega un aviso. Si eres admin, asígnalo a un agente desde el prospecto.',
      },
      {
        title: '¿Quién ve qué?',
        description:
          'Con el permiso <b>Asignar</b> de Prospectos se ven <b>todos</b> y se asignan. Sin él, cada agente ve solo <b>los suyos</b>. Se configura en Usuarios → Roles.',
      },
    ],
  },
  {
    id: 'commissions',
    title: 'Comisiones y sueldos',
    path: '/commissions',
    module: 'comisiones',
    steps: [
      {
        title: 'Comisiones de tu equipo 💸',
        description:
          'Aquí se calcula <b>solo</b> la comisión de cada venta según la regla de cada agente, y registras lo que les pagas (comisiones, sueldo, bonos). No tienes que capturar nada venta por venta.',
      },
      {
        element: 'page-summary',
        title: 'Resumen',
        description:
          '<b>Por pagar</b>: ya se ganó y falta pagarla. <b>Por ganar</b>: falta que el cliente pague. <b>Ganado este mes</b>: comisiones que se ganaron este mes (cuando el cliente pagó). <b>A descontar</b>: comisiones pagadas de ventas que después se cancelaron.',
      },
      {
        element: 'comm-agent',
        title: 'Cada agente',
        description: 'Su regla, su sueldo y cuánto lleva <b>por pagar</b>, <b>por ganar</b> y <b>pagado</b>. Si dice <b>Sin configurar</b>, todavía no genera comisiones.',
      },
      {
        element: 'comm-configure',
        title: '1. Configura sueldo y %',
        description:
          'Pon su <b>sueldo base</b> (y cada cuándo), el <b>% de comisión</b> y si es sobre la <b>ganancia</b> o el <b>total vendido</b>. Elige <b>cuándo se gana</b>: cuando el cliente liquida (recomendado), según lo cobrado o al vender.',
      },
      {
        title: '2. ¿Desde qué fecha?',
        description:
          'En <b>Comisiona desde</b> eliges desde cuándo cuenta. Con <b>cuando el cliente liquida</b> entran las ventas que se liquiden desde esa fecha, aunque se hayan vendido antes. Cada comisión cuenta en el <b>mes en que se gana</b>, y en <b>Por venta</b> puedes filtrar por ese mes.',
      },
      {
        element: 'comm-tabs',
        title: '3. Revisa por venta',
        description:
          'En <b>Por venta</b> ves cada venta con su comisión, cuánto ha pagado el cliente y su estado. Con el lápiz ✏️ le pones <b>otro %</b> o un <b>monto fijo</b> solo a esa venta (venta compartida, grupo, promoción).',
      },
      {
        element: 'comm-pay',
        title: '4. Paga al agente',
        description:
          'Con <b>Pagar</b> eliges las comisiones a pagar, agregas su <b>sueldo</b>, un <b>bono</b> o un <b>descuento</b> y la cuenta de donde sale el dinero. Se registra el egreso en Bancos.',
      },
      {
        title: '5. Historial y correcciones',
        description:
          'En la pestaña <b>Pagos</b> está cada pago con su desglose. Si te equivocas, <b>Anular</b> regresa el dinero a la cuenta y las comisiones vuelven a quedar pendientes. Si una venta se cancela, su comisión se ajusta sola.',
      },
      {
        title: '¿Y los agentes?',
        description:
          'Con permiso de <b>ver</b> y la opción <b>solo lo mío</b>, cada agente ve únicamente <b>sus</b> comisiones: cuánto le deben y cuánto le falta por ganar. Solo el admin configura y paga.',
      },
    ],
  },
  {
    id: 'suppliers',
    title: 'Proveedores',
    path: '/suppliers',
    module: 'proveedores',
    steps: [
      { element: 'page-action', title: 'Nuevo proveedor', description: 'Hoteles, aerolíneas, transportistas… con su tipo de servicio y contacto.' },
      { element: 'page-filters', title: 'Buscar', description: 'Por nombre, correo, teléfono o tipo.' },
      { element: 'page-list', title: 'Proveedores', description: historyTip },
    ],
  },
  {
    id: 'debts',
    title: 'Deudas a proveedores',
    path: '/suppliers/debts',
    module: 'proveedores',
    steps: [
      { element: 'page-summary', title: 'Resumen', description: 'Cuánto debes en total, cuánto has pagado y cuánto falta.' },
      {
        element: 'page-list',
        title: 'Por proveedor',
        description: 'Entra a un proveedor para ver la deuda <b>por venta</b> y registrar pagos desde tus cuentas bancarias.',
      },
      {
        title: 'Ver la venta sin salir',
        description: 'Dentro de un proveedor, el <b>ojo 👁</b> o el <b>folio</b> abren la venta en un <b>panel a la derecha</b>: cliente, saldo y proveedores. Si entras a la venta completa, la flecha ← te regresa a este proveedor.',
      },
      {
        title: 'También desde la venta',
        description: 'En cada venta, la pestaña <b>Proveedores</b> tiene el mismo botón <b>Pagar</b>. Paga desde donde te quede más cómodo: se registra igual.',
      },
      { element: 'section-tabs', title: 'Directorio', description: 'Los datos de contacto de tus proveedores están en la pestaña <b>Directorio</b>.' },
    ],
  },
  {
    id: 'banks',
    title: 'Bancos',
    path: '/banks',
    module: 'bancos',
    steps: [
      { element: 'page-action', title: 'Nueva cuenta', description: 'Registra tus cuentas (débito, crédito, ahorro) con su saldo inicial.' },
      {
        element: 'page-summary',
        title: 'Saldo total',
        description: 'Entra a una cuenta para ver y registrar <b>ingresos</b>, <b>egresos</b> y <b>transferencias</b>. Los abonos de clientes llegan aquí solos.',
      },
      {
        title: 'Categoría de los egresos',
        description:
          'Al registrar un egreso elige su <b>categoría</b> (oficina, publicidad y diseño, mantenimiento…). Así se resta en la <b>utilidad neta</b> del Dashboard. Un <b>retiro del dueño</b> o algo que <b>no es gasto</b> no se resta. Puedes cambiarla después desde el detalle del movimiento.',
      },
    ],
  },
  {
    id: 'users',
    title: 'Usuarios y roles',
    path: '/users',
    module: 'usuarios',
    steps: [
      { element: 'page-action', title: 'Invitar', description: 'Envía una invitación por correo con el rol que tendrá.' },
      {
        element: 'page-tabs',
        title: 'Usuarios, roles e invitaciones',
        description: 'En <b>Usuarios</b> los editas, desactivas o eliminas. En <b>Roles</b> defines qué apartados ve cada quien. En <b>Invitaciones</b> reenvías las pendientes.',
      },
    ],
  },
  {
    id: 'audit',
    title: 'Bitácora',
    path: '/audit',
    module: 'usuarios',
    steps: [
      { element: 'page-filters', title: 'Filtros', description: 'Filtra por apartado, usuario o tipo de acción (crear, modificar, eliminar).' },
      { title: 'Línea de tiempo', description: 'Cada cambio muestra quién lo hizo, cuándo y el valor <b>anterior → nuevo</b>.' },
    ],
  },
  {
    id: 'profile',
    title: 'Mi perfil y notificaciones',
    path: '/profile',
    steps: [
      { title: 'Tu perfil', description: 'Aquí cambias tu foto, nombre, teléfono, correo de acceso y contraseña. Todo es solo tuyo: no afecta al resto del equipo.' },
      {
        element: 'profile-nav',
        title: 'Todo por pestañas',
        description: '<b>Cuenta</b> (tus datos), <b>Seguridad</b> (contraseña, verificación en dos pasos y sesiones abiertas), <b>Avisos y app</b> (instalar NIIX, notificaciones y sonido, se configuran en <b>cada dispositivo</b>) y <b>Calendario</b> (tu agenda en Google o iPhone).',
      },
    ],
  },
  {
    id: 'settings',
    title: 'Configuración',
    path: '/settings',
    module: 'configuracion',
    steps: [
      {
        element: 'settings-nav',
        title: 'Todo ordenado por temas',
        description: 'Elige una sección del menú: <b>Agencia</b> (datos, plan, dominio), <b>Ventas</b> (textos del PDF, cancelaciones), <b>Comunicación</b> (mensajes de WhatsApp y Pilo IA), <b>Reportes</b> y <b>Seguridad y datos</b>.',
      },
      {
        element: 'settings-agency',
        title: 'Datos de la agencia',
        description: 'Logo, nombre y contacto. A la derecha ves cómo quedan en tus PDF. El logo se guarda solo; el resto con la barra de <b>Guardar</b> que aparece abajo al hacer un cambio.',
      },
    ],
  },
];

export const ALL_TOURS = [GENERAL_TOUR, NAV_TOUR, ...SECTION_TOURS];

/** ¿Este tour corre en esta pagina? */
export const tourRunsOn = (tour: TourDef, pathname: string) => tour.path === pathname || !!tour.match?.test(pathname);

/** Tour de la pagina actual. */
export function tourForPath(pathname: string): TourDef | undefined {
  return SECTION_TOURS.find((t) => t.path === pathname) ?? SECTION_TOURS.find((t) => t.match?.test(pathname));
}
