// "¿Qué ves aquí?": explicacion corta de cada pantalla. Aparece la primera vez
// que alguien entra (se puede volver a ver desde Pilo). Si la pantalla tiene
// guia paso a paso, `tour` es su id en lib/tours.
//
// Escribe en corto: que es la pantalla y 2-4 puntos de como se usa.

export interface PageHelp {
  title: string;
  intro: string;
  points: string[];
  tour?: string;
}

const HELP: Record<string, PageHelp> = {
  '/dashboard': {
    title: 'Tu inicio',
    intro: 'Lo que pasa hoy en tu agencia y lo que tienes que hacer.',
    points: [
      '<b>Qué hago hoy</b>: a quién cobrar, a quién escribir y a qué proveedor pagar, con el WhatsApp listo.',
      'Los <b>indicadores</b> comparan contra el mismo tramo del mes pasado.',
      'Pasa el mouse por las gráficas o toca los ⓘ para ver qué significa cada número.',
    ],
    tour: 'dashboard',
  },
  '/leads': {
    title: 'Prospectos',
    intro: 'Cada persona que pregunta por un viaje, aunque todavía no compre. Así nadie se queda sin respuesta.',
    points: [
      'Las columnas son las <b>etapas</b>: Nuevo → Contactado → Cotizado → Por apartar → Vendido. Arrastra la tarjeta para moverla.',
      'Toca una tarjeta para ver su detalle: <b>WhatsApp</b>, <b>Cotizar</b> o <b>Registrar venta</b> (lo pasa a Clientes solo).',
      'Ponle un <b>siguiente paso</b> con fecha y te lo recordamos en tu Inicio.',
    ],
    tour: 'leads',
  },
  '/quotations': {
    title: 'Cotizaciones',
    intro: 'Las propuestas que le mandas a tus clientes, antes de que paguen.',
    points: [
      '<b>Presentar</b> la muestra a pantalla completa frente a tu cliente: destino, hotel con fotos, itinerario y al final el precio.',
      '<b>Link para el cliente</b> le manda una página bonita con «Quiero apartar» (también como presentación). Ambos están en el menú ⋯ de cada cotización.',
      'Cuando acepte, <b>conviértela en venta</b> sin volver a capturar.',
      'Pasa el mouse por el folio para ver si ya la abrió.',
    ],
    tour: 'quotations',
  },
  '/quotations/new': {
    title: 'Nueva cotización',
    intro: 'Arma la propuesta para tu cliente: servicios, itinerario y cómo verá el precio.',
    points: [
      '<b>Usar plantilla</b> llena el paquete en segundos; ajústalo a este viaje. Y si lo vas a repetir, <b>Guardar como plantilla</b>.',
      'Cada servicio lleva <b>sus fechas</b> (entrada y salida del hotel, ida y regreso del vuelo). Con ellas se arma la agenda del viaje.',
      '<b>Itinerario</b>: el día por día que verá tu cliente. Carga uno de tus <b>Guardados</b> o captúralo.',
      '<b>¿Cómo ve el precio tu cliente?</b>: solo el total, el precio de cada servicio o ambos. Aplica al link, la presentación y el PDF.',
    ],
  },
  '/sales/new': {
    title: 'Nueva venta',
    intro: 'Registra el viaje que ya se vendió: cliente, servicios, precio y plan de pagos.',
    points: [
      '<b>Usar plantilla</b> carga un paquete armado; ajústalo a este viaje.',
      'Cada servicio lleva <b>sus fechas</b> y su costo con el proveedor: así sabes tu ganancia y lo que le debes.',
      'Elige el <b>plan de pagos</b> (contado, quincenal, mensual o fechas libres) y el anticipo.',
      'Al editar, lo que cambias se marca en <b>ámbar</b> hasta que guardes, y si sales sin guardar te avisamos.',
    ],
  },
  '/templates': {
    title: 'Plantillas',
    intro: 'Paquetes armados que vendes seguido, para cotizar o vender en segundos.',
    points: [
      'Con <b>Crear venta</b> o <b>Crear cotización</b> se abre el formulario ya lleno.',
      'Filtra por <b>destino</b> o por lo que incluyen (itinerario, vuelo, tours) y ordénalas por nombre o precio.',
      'Los <b>itinerarios guardados</b> (solo el día por día, sin servicios ni precio) viven en su propia biblioteca: ábrela desde cualquier itinerario con <b>Guardados</b>.',
    ],
    tour: 'templates',
  },
  '/sales': {
    title: 'Ventas',
    intro: 'Todas tus ventas: qué se vendió, a quién y cuánto falta cobrar.',
    points: [
      'Entra a una venta (👁) para cobrar, pagar a proveedores y descargar su estado de cuenta.',
      'Pasa el mouse por el <b>folio</b> o el <b>cliente</b> para ver su tarjeta sin abrir nada.',
      'Las pestañas de arriba llevan a <b>Torre de control</b> (cobranza), <b>Metas</b>, <b>Márgenes</b> y <b>Calendario</b>.',
    ],
    tour: 'sales',
  },
  '/sales/tower': {
    title: 'Torre de control',
    intro: 'Toda la cobranza en un solo lugar: lo vencido, lo que vence pronto y quién viaja.',
    points: ['Empieza por lo <b>vencido</b> (rojo).', 'El modo cobranza te pasa cliente por cliente con el recordatorio de WhatsApp listo.'],
  },
  '/sales/goals': {
    title: 'Metas',
    intro: 'Cuánto quiere vender la agencia (y cada agente) en el mes, y cómo va.',
    points: ['Define la meta del mes y la de cada agente.', 'El avance se actualiza solo con cada venta.'],
  },
  '/sales/margins': {
    title: 'Márgenes',
    intro: 'Cuánto ganas en cada venta: precio de venta menos lo que pagas a proveedores.',
    points: ['Revisa las ventas con margen bajo para ajustar tus precios.'],
  },
  '/bandeja': {
    title: 'Bandeja',
    intro: 'Los chats de WhatsApp, Facebook e Instagram de tu agencia en un solo lugar.',
    points: [
      'Con el <b>reloj</b> junto a Enviar programas un mensaje para más tarde (dentro de las 24 h que deja Meta desde el último mensaje del cliente).',
      'Toca el <b>avatar</b> de un chat (o “Seleccionar varios” en su menú) para elegir varios y marcarlos leídos, archivarlos, etiquetarlos, asignarlos o recordártelos de una vez.',
      'Desliza un chat (en el cel) o usa el ⋯ para fijarlo, archivarlo o cambiar su etapa.',
    ],
  },
  '/campanas': {
    title: 'Campañas de WhatsApp',
    intro: 'Manda una plantilla aprobada por Meta a muchos clientes y prospectos a la vez, y ve quién la recibió, la leyó y respondió.',
    points: [
      'Solo les llega a quienes <b>aceptaron promociones por WhatsApp</b> (casilla en la ficha del cliente o del prospecto). Quien responde <b>BAJA</b> deja de recibirlas solo.',
      'Las plantillas se crean y aprueban en Meta; aquí toca <b>Sincronizar</b> para traerlas.',
      'Sale en tandas de 9 am a 8 pm y respeta el límite diario de tu número. Si muchos fallan o Meta baja la calidad, se pausa sola para cuidar tu número.',
      'Meta cobra cada mensaje a la tarjeta de tu agencia (≈ $0.73 MXN en México). Las respuestas llegan a tu Bandeja: quien responde se vuelve prospecto y le llega a un asesor.',
      'En cada campaña ves las <b>ventas</b> de quienes la recibieron (30 días después). Si se te acaban los contactos del mes, compra un <b>paquete extra</b> desde el recuadro de contactos.',
    ],
  },
  '/campanas/resultados': {
    title: 'Resultados de campañas',
    intro: 'Cuánto vendiste gracias a tus campañas de WhatsApp y qué funciona mejor.',
    points: [
      '<b>Ventas</b>: compras del cliente o prospecto hasta 30 días después de recibir el mensaje.',
      '<b>Retorno</b>: lo vendido entre el costo estimado de los mensajes (lo que cobra Meta). Ejemplo: 25× = por cada $1 vendiste $25.',
      '<b>Plantillas</b>: compara cuál hace que más gente responda y compre; la mejor se marca con 🏆 (con al menos 50 envíos).',
      'Filtra por periodo y por campañas manuales o automáticas. Toca una campaña para ver quién respondió y quién compró.',
    ],
  },
  '/campanas/automaticas': {
    title: 'Campañas automáticas',
    intro: 'Campañas que salen solas cada día con una plantilla aprobada: cumpleaños, después del viaje y preventas de temporada.',
    points: [
      '<b>Cumpleaños</b>: felicita a cada cliente el día de su cumpleaños (fecha de nacimiento en su ficha).',
      '<b>Después del viaje</b>: escríbele X días después de su regreso, para pedir su opinión u ofrecer el siguiente viaje.',
      '<b>Preventa de temporada</b>: el día que elijas (o cada año), a quienes viajaron en esa temporada y, si quieres, a prospectos interesados en sus destinos.',
      'Cada envío aparece en Campañas con su embudo y sus ventas, y usa los contactos del mes. Solo les llega a quienes aceptaron promociones.',
    ],
  },
  '/campanas/plantillas': {
    title: 'Plantillas de WhatsApp',
    intro: 'Los mensajes que usan tus campañas. Meta revisa cada plantilla antes de que puedas usarla.',
    points: [
      'Con <b>Nueva plantilla</b> la escribes tú o le pides a <b>Pilo</b> una propuesta; solo usa los precios y fechas que tú le des.',
      'Usa los botones <b>+ Nombre</b>, <b>+ Destino</b> y <b>+ Agencia</b> para que cada cliente vea su propio dato.',
      'Meta suele aprobarlas en minutos; te avisamos cuando pase. Si la rechaza, verás el motivo para ajustarla.',
    ],
  },
  '/agenda': {
    title: 'Agenda',
    intro: 'Reuniones, cumpleaños, aniversarios, feriados y fechas importantes de tu agencia en un solo lugar.',
    points: [
      'Usa las <b>capas</b> de arriba para ver solo lo que te interesa (equipo, clientes, proveedores, feriados, viajes).',
      '<b>Nuevo</b> agenda una reunión con link (Meet, Zoom, Teams), invita a tu equipo y te avisa antes de empezar.',
      'En un cumpleaños toca <b>Felicitar</b> para mandar el WhatsApp listo.',
      'Los cumpleaños salen de la fecha de nacimiento del cliente, del usuario o del contacto del proveedor.',
    ],
  },
  '/team/absences': {
    title: 'Vacaciones y permisos',
    intro: 'Tu equipo pide días desde aquí, quien administra aprueba y el sistema lleva el saldo de vacaciones de cada quien.',
    points: [
      '<b>Pedir días</b>: elige vacaciones, permiso, incapacidad o home office; te dice cuántos días hábiles son (sin feriados oficiales) y cuánto te queda.',
      'El <b>motivo</b> solo lo ven quien pide y quien aprueba; el resto del equipo solo ve que estás fuera.',
      'Las vacaciones siguen la ley (art. 76 LFT): 12 días al primer año, +2 por año hasta 20, y luego +2 cada 5 años. Requiere la fecha de ingreso.',
      'Lo aprobado sale en la Agenda, y la Bandeja no le asigna chats nuevos a quien está fuera.',
    ],
  },
  '/calendar': {
    title: 'Calendario',
    intro: 'Salidas y regresos de tus clientes en el calendario.',
    points: ['Toca un viaje para ver su <b>vistazo rápido</b> sin salir del calendario.'],
    tour: 'calendar',
  },
  '/clients': {
    title: 'Clientes',
    intro: 'Las personas a las que ya les cotizaste o vendiste.',
    points: [
      'Pasa el mouse por un nombre: verás cuánto ha comprado, cuánto debe y su próximo viaje.',
      'Los prospectos pasan aquí solos al cotizarles o venderles.',
    ],
    tour: 'clients',
  },
  '/suppliers/debts': {
    title: 'Lo que debes a proveedores',
    intro: 'Cuánto le debes a cada proveedor (hotel, aerolínea, mayorista) por tus ventas.',
    points: [
      'Entra a un proveedor para ver la deuda <b>venta por venta</b> y pagar desde tus cuentas.',
      'El <b>semáforo</b> marca lo que vence pronto (amarillo) o ya venció (rojo).',
      'El <b>ojo 👁</b> abre la venta en un panel, sin salir de aquí.',
    ],
    tour: 'debts',
  },
  '/suppliers': {
    title: 'Directorio de proveedores',
    intro: 'Los datos de contacto de tus proveedores. Lo que les debes está en la pestaña <b>Lo que debo</b>.',
    points: ['Al capturar una venta, cada servicio se liga a su proveedor y su costo.'],
    tour: 'suppliers',
  },
  '/efectivo': {
    title: 'Efectivo',
    intro: 'El efectivo que cobra cada quien queda en <b>su caja</b> hasta que lo entrega.',
    points: [
      'Al registrar un cobro en <b>Efectivo</b>, el dinero entra solo a tu caja (si no tienes, se crea de un clic).',
      'Cuando lo deposites o lo dejes en la oficina, usa <b>Entregar efectivo</b>: queda <b>en camino</b> hasta que quien administra el dinero confirma que lo recibió.',
      'Al confirmarse se hace el traspaso en Bancos solo. Si alguien trae efectivo más días de los permitidos, NIIX avisa.',
    ],
  },
  '/banks': {
    title: 'Bancos',
    intro: 'Tus cuentas y todo el dinero que entra y sale.',
    points: [
      'Los abonos de clientes y los pagos a proveedores se registran aquí solos.',
      'Al registrar un egreso, elige bien su <b>categoría</b>: así se calcula tu utilidad neta.',
    ],
    tour: 'banks',
  },
  '/expenses': {
    title: 'Gastos fijos',
    intro: 'Renta, luz, internet… lo que pagas cada mes. Te avisamos antes de que venza.',
    points: ['Con <b>Pagar</b> se descuenta de la cuenta y pasa al siguiente vencimiento.'],
    tour: 'expenses',
  },
  '/commissions': {
    title: 'Comisiones',
    intro: 'La comisión de cada venta se calcula sola según la regla de cada agente.',
    points: ['Configura el % y el sueldo de cada agente.', 'Con <b>Pagar</b> registras lo que le pagas (comisiones, sueldo, bonos).'],
    tour: 'commissions',
  },
  '/destinations': {
    title: 'Catálogo: destinos',
    intro: 'Lo que vendes se captura una vez y se reutiliza en cada venta o cotización.',
    points: ['Usa las pestañas para pasar a <b>Hoteles</b>, <b>Servicios</b> y <b>Temporadas</b>.'],
    tour: 'destinations',
  },
  '/hotels': {
    title: 'Catálogo: hoteles',
    intro: 'Tus hoteles con plan, fotos y qué incluyen. Al vender solo los eliges.',
    points: ['Los hoteles marcados para la web aparecen en tu página.'],
    tour: 'hotels',
  },
  '/services': {
    title: 'Catálogo: servicios',
    intro: 'Vuelos, tours y transporte que vendes seguido.',
    points: ['En la venta elige «Del catálogo» y se llenan todos los datos.'],
    tour: 'services',
  },
  '/seasons': {
    title: 'Catálogo: temporadas',
    intro: 'Semana Santa, verano, diciembre… cada una con su color para reconocerla.',
    points: [],
    tour: 'seasons',
  },
  '/raffles': {
    title: 'Rifas',
    intro: 'Rifas para tus clientes, con sorteo animado.',
    points: ['Agrega participantes y sus boletos; el sorteo se hace en pantalla.'],
    tour: 'raffles',
  },
  '/events': {
    title: 'Eventos',
    intro: 'Eventos con invitación digital y entrada con QR.',
    points: ['Manda la invitación por WhatsApp y escanea el QR en la entrada.'],
    tour: 'events',
  },
  '/users': {
    title: 'Equipo',
    intro: 'Quién usa NIIX en tu agencia y qué puede ver cada quien.',
    points: ['En <b>Roles</b> decides qué apartados ve cada puesto y si solo ve «lo suyo».'],
    tour: 'users',
  },
  '/audit': {
    title: 'Bitácora',
    intro: 'Quién cambió qué y cuándo, con el valor anterior y el nuevo.',
    points: [],
    tour: 'audit',
  },
  '/audit/help': {
    title: 'Ayuda del equipo',
    intro: 'Qué ayudas usa tu equipo, cuáles no le sirvieron y las dudas que te escribió.',
    points: [
      'Empieza por <b>Dudas que te escribieron</b>: cada una también te llega como aviso.',
      'Si un ⓘ se abre mucho o una ayuda tiene muchos 👎, esa parte confunde: explícala al equipo o avísanos para mejorarla.',
    ],
  },
  '/settings': {
    title: 'Configuración',
    intro: 'Los datos de tu agencia, tu página web y los mensajes de WhatsApp.',
    points: ['Lo que pongas aquí sale en tus PDF, tu página y los links para clientes.'],
    tour: 'settings',
  },
};

/** Detalle de una venta (cualquier folio). */
const SALE_DETAIL: PageHelp = {
  title: 'Detalle de la venta',
  intro: 'Todo lo de esta venta en un solo lugar, entres por donde entres.',
  points: [
    '<b>Relacionado</b>: el cliente, su prospecto, WhatsApp, el saldo y lo que debes a proveedores.',
    'Pestañas: <b>Cobros</b> (abonos del cliente), <b>Proveedores</b> (pagarles), <b>Documentos</b> e <b>Historial</b>.',
    'La flecha ← te regresa a donde estabas.',
  ],
  tour: 'sale-detail',
};

export function pageHelpFor(pathname: string): { key: string; help: PageHelp } | null {
  if (HELP[pathname]) return { key: pathname, help: HELP[pathname] };
  if (/^\/sales\/(?!new$|goals$|margins$|tower$)[^/]+$/.test(pathname)) return { key: '/sales/[id]', help: SALE_DETAIL };
  // Editar usa la misma explicacion que crear (los mismos campos)
  if (/^\/quotations\/[^/]+\/edit$/.test(pathname)) return { key: '/quotations/new', help: HELP['/quotations/new'] };
  if (/^\/sales\/[^/]+\/edit$/.test(pathname)) return { key: '/sales/new', help: HELP['/sales/new'] };
  return null;
}

/** Todas las pantallas con explicacion (para el Centro de ayuda). */
export function allPageHelp(): { path: string; help: PageHelp }[] {
  return Object.entries(HELP).map(([path, help]) => ({ path, help }));
}
