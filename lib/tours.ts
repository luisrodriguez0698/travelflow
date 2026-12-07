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
  /** Permiso necesario para ver la pagina (sin permiso, no se ofrece). */
  module?: string;
  steps: TourStep[];
}

const historyTip =
  'El círculo con iniciales es <b>quién lo creó</b>. Haz clic en él para ver el <b>historial</b>: quién lo modificó, qué cambió y cuándo.';

export const GENERAL_TOUR: TourDef = {
  id: 'general',
  title: 'Recorrido general del sistema',
  path: '/dashboard',
  steps: [
    {
      title: '¡Bienvenido a TravelFlow! ✈️',
      description:
        'Te mostramos en un minuto dónde está cada cosa. Puedes salir cuando quieras con <b>Esc</b> y repetirlo desde el botón <b>?</b> de arriba.',
    },
    {
      element: 'nav-group-Comercial',
      title: 'Comercial',
      description: 'Tu día a día: <b>clientes</b>, <b>ventas</b>, <b>metas</b>, <b>cotizaciones</b> y <b>plantillas</b> de paquetes.',
    },
    {
      element: 'nav-group-Catálogo',
      title: 'Catálogo',
      description: 'Lo que vendes: <b>destinos</b>, <b>hoteles</b>, <b>servicios</b> (vuelos, tours, transporte) y <b>temporadas</b>. Se captura una vez y se reutiliza.',
    },
    {
      element: 'nav-group-Finanzas',
      title: 'Finanzas',
      description: '<b>Proveedores</b>, lo que les <b>debes</b> por cada venta, tus <b>cuentas bancarias</b>, los <b>gastos fijos</b> y las <b>comisiones</b> y sueldos de tu equipo.',
    },
    {
      element: 'nav-group-Administración',
      title: 'Administración',
      description: '<b>Usuarios</b> y permisos, la <b>bitácora</b> de cambios y la <b>configuración</b> de tu agencia.',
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
    { element: 'navbar-calendar', title: 'Calendario', description: 'Salidas de viajes y fechas de pago en vista de calendario.' },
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

export const SECTION_TOURS: TourDef[] = [
  {
    id: 'dashboard',
    title: 'Dashboard',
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
        description: `Con 👁 ves el detalle y registras abonos; con ✏️ la editas. ${historyTip}`,
      },
    ],
  },
  {
    id: 'sales-new',
    title: 'Crear una venta',
    path: '/sales/new',
    module: 'ventas',
    steps: [
      { element: 'form-client', title: '1. Cliente y fechas', description: 'Elige al cliente (o créalo con <b>+</b>) y las fechas de salida y regreso.' },
      {
        element: 'form-services',
        title: '2. Servicios del paquete',
        description: 'Agrega <b>habitaciones</b>, <b>vuelos</b>, <b>tours</b> y <b>transporte</b>. Puedes tomarlos del catálogo para no capturar todo; el costo neto se suma solo.',
      },
      {
        element: 'form-pricing',
        title: '3. Precio y forma de pago',
        description: 'Escribe el precio de venta y verás tu ganancia. Con <b>Crédito</b> defines anticipo, número de pagos y frecuencia, con vista previa del plan.',
      },
      {
        element: 'form-actions',
        title: '4. Plantillas y guardar',
        description: '<b>Usar plantilla</b> carga un paquete armado; <b>Guardar como plantilla</b> guarda este para la próxima. Al final, <b>Crear venta</b>.',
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
    ],
  },
  {
    id: 'quotations-new',
    title: 'Crear una cotización',
    path: '/quotations/new',
    module: 'cotizaciones',
    steps: [
      { element: 'form-client', title: '1. Cliente y fechas', description: 'Elige al cliente y las fechas tentativas del viaje.' },
      { element: 'form-services', title: '2. Servicios', description: 'Agrega lo que incluye el paquete; puedes tomarlo del catálogo.' },
      { element: 'form-pricing', title: '3. Precio', description: 'Precio que le ofreces al cliente y tu ganancia estimada.' },
      { element: 'form-actions', title: '4. Plantillas y guardar', description: 'Carga o guarda plantillas y crea la cotización. Abajo puedes poner su <b>fecha de vigencia</b>.' },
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
      { element: 'page-list', title: 'Tus clientes', description: `Entra a un cliente para ver todas sus ventas. ${historyTip}` },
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
      { title: 'Tu perfil', description: 'Aquí cambias tu nombre, teléfono, correo de acceso y contraseña.' },
      {
        element: 'profile-app',
        title: 'App y notificaciones',
        description: 'Instala TravelFlow como app y activa las <b>notificaciones</b> (cuotas por vencer y la actividad del equipo) y el <b>sonido</b>. Se configura en <b>cada dispositivo</b>: hazlo en tu celular y en tu PC.',
      },
    ],
  },
  {
    id: 'settings',
    title: 'Configuración',
    path: '/settings',
    module: 'configuracion',
    steps: [
      { element: 'settings-agency', title: 'Datos de la agencia', description: 'Logo, contacto y políticas. Aparecen en los PDF de ventas y cotizaciones.' },
      {
        element: 'settings-messages',
        title: 'Mensajes de WhatsApp',
        description: 'Edita el texto de cada seguimiento (bienvenida, cotización, cobranza, viaje, reseña). Usa variables como <b>{nombre}</b> o <b>{destino}</b> y mira la vista previa.',
      },
      { element: 'settings-danger', title: 'Zona de peligro', description: 'Solo el propietario: restablecer datos o eliminar la agencia.' },
    ],
  },
];

export const ALL_TOURS = [GENERAL_TOUR, ...SECTION_TOURS];

/** Tour de la pagina actual. */
export function tourForPath(pathname: string): TourDef | undefined {
  return SECTION_TOURS.find((t) => t.path === pathname);
}
