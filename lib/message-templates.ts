// Plantillas de WhatsApp (sin dependencias de servidor: se usa en API y en UI).
// Cada agencia puede editar el texto en Configuracion; si no, se usa el de aqui.
//
// Variables: {nombre}, {destino}, {link}... Lo que va entre [corchetes] se quita
// completo si alguna variable de adentro viene vacia, p. ej. "tu viaje[ a {destino}]".

export const TEMPLATE_VARS = {
  nombre: 'Nombre del cliente',
  destino: 'Destino',
  monto: 'Monto',
  fecha: 'Fecha',
  dias: 'Días que faltan',
  link: 'Link',
  agente: 'Tu nombre',
  agencia: 'Nombre de la agencia',
} as const;
export type TemplateVar = keyof typeof TEMPLATE_VARS;
export type TemplateValues = Partial<Record<TemplateVar, string | number | null | undefined>>;

interface TemplateDef {
  group: 'Prospectos' | 'Cotizaciones' | 'Cobranza' | 'Viaje' | 'Clientes';
  label: string;
  /** Cuando lo sugiere el sistema */
  when: string;
  vars: TemplateVar[];
  /** Que es {link} en esta plantilla */
  linkHint?: string;
  body: string;
}

const SIGN = '\n\n{agencia}';

export const MESSAGE_TEMPLATES = {
  LEAD_WELCOME: {
    group: 'Prospectos',
    label: 'Bienvenida',
    when: 'Prospecto nuevo que nadie ha contactado',
    vars: ['nombre', 'destino', 'agente', 'agencia'],
    body: 'Hola {nombre} 👋, [soy {agente}, ]gracias por escribirnos[ por tu viaje a {destino}]. ¿Me compartes fechas y cuántas personas viajan para prepararte tu cotización? ✈️' + SIGN,
  },
  LEAD_FOLLOWUP: {
    group: 'Prospectos',
    label: 'Seguimiento',
    when: 'El siguiente paso del prospecto es hoy o está atrasado',
    vars: ['nombre', 'destino', 'agente', 'agencia'],
    body: 'Hola {nombre} 👋, ¿cómo vas con tu viaje[ a {destino}]? Quedo al pendiente para ayudarte ✈️' + SIGN,
  },
  QUOTE_SEND: {
    group: 'Cotizaciones',
    label: 'Enviar cotización',
    when: 'Al mandar el link de la cotización',
    vars: ['nombre', 'destino', 'link', 'fecha', 'agente', 'agencia'],
    linkHint: 'link de la cotización',
    body: '¡Hola {nombre}! ✈️ Te comparto la cotización de tu viaje[ a {destino}], con fotos, precio y plan de pagos:\n{link}\n\nSi te gusta, presiona «Quiero apartar» y te ayudo a reservar.[ Precios válidos hasta el {fecha}.]' + SIGN,
  },
  QUOTE_NO_REPLY: {
    group: 'Cotizaciones',
    label: '¿Pudiste revisarla?',
    when: '2 días después de cotizar, si no ha dicho nada',
    vars: ['nombre', 'destino', 'link', 'agente', 'agencia'],
    linkHint: 'link de la cotización (si está activo)',
    body: 'Hola {nombre} 👋, ¿pudiste revisar tu cotización[ para {destino}]? Si quieres ajustamos fechas, hotel o forma de pago.[ Aquí la tienes de nuevo:\n{link}]' + SIGN,
  },
  QUOTE_VIEWED: {
    group: 'Cotizaciones',
    label: 'La está revisando',
    when: 'Abrió la cotización 3 veces o más',
    vars: ['nombre', 'destino', 'link', 'agente', 'agencia'],
    linkHint: 'link de la cotización',
    body: 'Hola {nombre} 👋, vi que estás revisando tu viaje[ a {destino}] 😊 ¿Te ayudo con alguna duda o te aparto tu lugar?' + SIGN,
  },
  QUOTE_ACCEPTED: {
    group: 'Cotizaciones',
    label: 'Quiere apartar',
    when: 'Presionó «Quiero apartar» en su cotización',
    vars: ['nombre', 'destino', 'monto', 'agente', 'agencia'],
    body: '¡Hola {nombre}! 🎉 Qué gusto que quieras apartar tu viaje[ a {destino}].[ El apartado es de {monto}.] Te comparto los datos para depositar y en cuanto me mandes tu comprobante te confirmo tu lugar ✈️' + SIGN,
  },
  QUOTE_EXPIRING: {
    group: 'Cotizaciones',
    label: 'Por vencer',
    when: 'La cotización vence en 3 días o menos',
    vars: ['nombre', 'destino', 'fecha', 'link', 'agente', 'agencia'],
    linkHint: 'link de la cotización (si está activo)',
    body: 'Hola {nombre} 👋, tu cotización[ para {destino}] está vigente hasta el {fecha}; después los precios pueden cambiar. ¿Te ayudo a apartar tu lugar? ✈️[\n{link}]' + SIGN,
  },
  PAYMENT_DUE: {
    group: 'Cobranza',
    label: 'Abono vence hoy',
    when: 'El abono vence hoy',
    vars: ['nombre', 'destino', 'monto', 'agencia'],
    body: 'Hola {nombre} 👋, te recordamos que hoy vence tu abono de {monto} de tu viaje[ a {destino}]. ¡Gracias!' + SIGN,
  },
  PAYMENT_OVERDUE: {
    group: 'Cobranza',
    label: 'Saldo atrasado',
    when: 'Tiene abonos vencidos',
    vars: ['nombre', 'destino', 'monto', 'fecha', 'agencia'],
    body: 'Hola {nombre} 👋, te recordamos que tienes un saldo pendiente de {monto} de tu viaje[ a {destino}][ (desde el {fecha})]. ¿Nos ayudas a ponerte al corriente? ¡Gracias!' + SIGN,
  },
  TRIP_PREP: {
    group: 'Viaje',
    label: 'Faltan días',
    when: 'El viaje sale en 7 días o menos',
    vars: ['nombre', 'destino', 'dias', 'link', 'agente', 'agencia'],
    linkHint: 'portal de su viaje (si está activo)',
    body:
      'Hola {nombre} 👋, ¡faltan {dias} días para tu viaje[ a {destino}]! ✈️ Para que todo salga perfecto:\n✅ Identificación oficial vigente\n✅ Pasaporte y visa si es internacional\n✅ Tus confirmaciones de hotel y vuelo[\n\nAquí tienes todo tu viaje: {link}]\n\n¿Tienes alguna duda?' +
      SIGN,
  },
  TRIP_TOMORROW: {
    group: 'Viaje',
    label: 'Buen viaje',
    when: 'El viaje sale mañana',
    vars: ['nombre', 'destino', 'agente', 'agencia'],
    body: 'Hola {nombre} 👋, ¡mañana empieza tu viaje[ a {destino}]! ✈️ Revisa tus documentos e identificaciones. Cualquier cosa aquí estamos. ¡Buen viaje!' + SIGN,
  },
  TRIP_RETURN: {
    group: 'Viaje',
    label: 'Pedir reseña',
    when: 'Regresó de su viaje hace 1 a 5 días',
    vars: ['nombre', 'destino', 'link', 'agente', 'agencia'],
    linkHint: 'reseña de Google o Facebook (Landing)',
    body: '¡Hola {nombre}! 🌴 ¿Qué tal tu viaje[ a {destino}]? Nos encantaría saber cómo te fue.[ Si te gustó nuestro servicio, ¿nos regalas una reseña? Nos ayuda muchísimo 🙏\n{link}]' + SIGN,
  },
  BIRTHDAY: {
    group: 'Clientes',
    label: 'Cumpleaños',
    when: 'Clientes que cumplen años este mes',
    vars: ['nombre', 'agencia'],
    body: '¡Feliz cumpleaños, {nombre}! 🎉🎂 Te deseamos un año lleno de viajes increíbles. Si quieres celebrar con una escapada, aquí estamos ✈️' + SIGN,
  },
  TRIP_ANNIVERSARY: {
    group: 'Clientes',
    label: 'Hace un año viajó',
    when: 'Viajó hace un año y no ha vuelto a comprar',
    vars: ['nombre', 'destino', 'agencia'],
    body: 'Hola {nombre} 👋, ¡hace un año estabas de viaje[ en {destino}]! 🌴 ¿Ya estás pensando en tu próxima aventura? Tenemos opciones increíbles para ti ✈️' + SIGN,
  },
} satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof MESSAGE_TEMPLATES;
export const TEMPLATE_KEYS = Object.keys(MESSAGE_TEMPLATES) as TemplateKey[];
export const isTemplateKey = (v: unknown): v is TemplateKey => typeof v === 'string' && v in MESSAGE_TEMPLATES;
export const TEMPLATE_GROUPS = ['Prospectos', 'Cotizaciones', 'Cobranza', 'Viaje', 'Clientes'] as const;

/** Texto de cada plantilla (las de la agencia encima de las del sistema). */
export type TemplateBodies = Record<TemplateKey, string>;
export const defaultBodies = (): TemplateBodies =>
  Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, MESSAGE_TEMPLATES[k].body])) as TemplateBodies;

export const MAX_TEMPLATE_LENGTH = 1500;

const value = (vars: TemplateValues, k: string) => {
  if (!(k in TEMPLATE_VARS)) return null;
  const v = vars[k as TemplateVar];
  return v === null || v === undefined ? '' : String(v).trim();
};

/** Llena la plantilla. Quita los [tramos] con datos vacios y limpia espacios. */
export function renderTemplate(body: string, vars: TemplateValues) {
  const withSegments = body.replace(/\[([^[\]]*)\]/g, (_, seg: string) => {
    const names = [...seg.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    return names.some((n) => value(vars, n) === '') ? '' : seg;
  });
  return withSegments
    .replace(/\{(\w+)\}/g, (m, k: string) => value(vars, k) ?? m)
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Link de WhatsApp (null si no hay un telefono valido). 10 digitos = Mexico. */
export function whatsappUrl(phone: string | null | undefined, text: string) {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) digits = `52${digits}`;
  if (digits.length < 11) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || '';
export const moneyText = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;

/** Datos de ejemplo para la vista previa en Configuracion */
export const SAMPLE_VALUES: TemplateValues = {
  nombre: 'Ana',
  destino: 'Cancún',
  monto: '$3,500',
  fecha: '15 de diciembre',
  dias: 5,
  link: 'https://tuagencia.com/c/…',
  agente: 'Luis',
  agencia: 'Tu agencia',
};
