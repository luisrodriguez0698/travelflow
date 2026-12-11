// Pilo, el asistente de Soporte NIIX: contesta al instante las dudas comunes y,
// si la persona pide un asesor (o Pilo no entiende dos veces), pasa la
// conversacion a una persona de soporte. Sin servidor: se puede probar solo.
//
// Los links van como [texto](/ruta) y solo se aceptan rutas internas.

export const BOT_NAME = 'Pilo · Asistente NIIX';
export const HUMAN_TOPIC = 'Hablar con un asesor';
const UNSURE_MARK = 'No estoy seguro de haber entendido';

export interface SupportTopic {
  id: string;
  emoji: string;
  label: string;
  keywords: string[];
  answer: string;
  /** Si coincide, gana sobre los demas ("no me cargan mis clientes" es una falla) */
  priority?: boolean;
}

export const SUPPORT_TOPICS: SupportTopic[] = [
  {
    id: 'venta',
    emoji: '🛒',
    label: 'Registrar una venta',
    keywords: ['venta', 'vender', 'registrar venta', 'nueva venta', 'reserva'],
    answer:
      'Para registrar una venta ve a **Ventas › Nueva venta**: eliges al cliente, el viaje y los montos. Te guío paso a paso aquí: [Registrar una venta](/sales/new?tour=sales-new)',
  },
  {
    id: 'abono',
    emoji: '💵',
    label: 'Registrar un pago o abono',
    keywords: ['pago', 'abono', 'abonar', 'cobro', 'cobrar', 'anticipo', 'deposito', 'saldo'],
    answer:
      'Abre la venta y entra a la pestaña **Cobros**: ahí está el plan de pagos y el botón **Registrar abono**: escribe lo que te pagó el cliente (exacto, menos o más) y el sistema lo reparte solo en las cuotas. Tus ventas están aquí: [Ver ventas](/sales)',
  },
  {
    id: 'cotizacion',
    emoji: '📝',
    label: 'Hacer una cotización',
    keywords: ['cotizacion', 'cotizar', 'presupuesto', 'propuesta'],
    answer:
      'En **Cotizaciones › Nueva** armas la propuesta y la compartes con un link o PDF. Cuando el cliente acepta, la conviertes en venta con un clic. Te guío aquí: [Nueva cotización](/quotations/new?tour=quotations-new)',
  },
  {
    id: 'clientes',
    emoji: '👥',
    label: 'Clientes',
    keywords: ['cliente', 'clientes', 'pasajero', 'contacto', 'importar'],
    answer:
      'En **Clientes** das de alta a tus pasajeros con sus datos y ves todo su historial de viajes y pagos. [Ir a Clientes](/clients) · [Nuevo cliente](/clients/new)',
  },
  {
    id: 'equipo',
    emoji: '🧑‍💼',
    label: 'Agregar a mi equipo',
    keywords: ['usuario', 'usuarios', 'equipo', 'empleado', 'vendedor', 'invitar', 'permiso', 'permisos', 'rol'],
    answer:
      'En **Equipo › Usuarios** tocas **Invitar Usuario**, le eliges su rol y le llega un correo para entrar. Los permisos se ajustan por rol. [Ir a Usuarios](/users)',
  },
  {
    id: 'plan',
    emoji: '💳',
    label: 'Mi plan y pagos',
    keywords: ['plan', 'factura', 'facturacion', 'suscripcion', 'mensualidad', 'precio', 'tarjeta', 'cobraron', 'mejorar', 'cambiar plan'],
    answer:
      'En **Mi plan** ves tu plan, lo que incluye, tus facturas y cómo pagar. Si quieres más usuarios o funciones, puedes mejorarlo ahí mismo. [Ver mi plan](/cuenta) · [Comparar planes](/mejorar)',
  },
  {
    id: 'acceso',
    emoji: '🔑',
    label: 'Contraseña y acceso',
    keywords: ['contrasena', 'password', 'clave', 'acceso', 'entrar', 'login', 'iniciar sesion', 'correo'],
    answer:
      'Tu contraseña y datos los cambias en **Mi perfil**. Si alguien de tu equipo no puede entrar, el administrador puede reenviarle la invitación desde Usuarios. [Ir a Mi perfil](/profile)',
  },
  {
    id: 'falla',
    emoji: '🛠️',
    label: 'Algo no funciona',
    priority: true,
    keywords: ['error', 'falla', 'no funciona', 'no carga', 'no me carga', 'no sirve', 'bug', 'lento', 'trabado', 'no abre', 'no aparece'],
    answer:
      'Lamento eso 😕. Prueba recargar la página (o cerrar y abrir la app). Si sigue pasando, toca **Hablar con un asesor** y cuéntanos en qué pantalla y qué intentabas hacer; si puedes, manda una captura 📸.',
  },
];

/** Minusculas y sin acentos, para comparar. */
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const HUMAN_WORDS = ['asesor', 'humano', 'persona real', 'una persona', 'agente', 'ejecutivo', 'alguien', 'llamar', 'llamada', 'hablar con', 'cancelar', 'cancelare', 'queja', 'urgente', 'reembolso'];

export const wantsHuman = (text: string) => {
  const t = norm(text);
  return t === norm(HUMAN_TOPIC) || HUMAN_WORDS.some((w) => t.includes(w));
};

/** El tema que mejor coincide (por el boton o por palabras clave). */
export function matchTopic(text: string): SupportTopic | null {
  const t = norm(text);
  if (!t) return null;
  const exact = SUPPORT_TOPICS.find((x) => norm(x.label) === t);
  if (exact) return exact;
  const urgent = SUPPORT_TOPICS.find((x) => x.priority && x.keywords.some((k) => t.includes(norm(k))));
  if (urgent) return urgent;
  let best: { topic: SupportTopic; score: number } | null = null;
  for (const topic of SUPPORT_TOPICS) {
    const score = topic.keywords.reduce((n, k) => (t.includes(norm(k)) ? n + norm(k).length : n), 0);
    if (score > 0 && (!best || score > best.score)) best = { topic, score };
  }
  return best?.topic ?? null;
}

export interface BotInput {
  text: string;
  hasFile: boolean;
  firstName: string;
  /** Primer mensaje de esta conversacion */
  first: boolean;
  /** La respuesta anterior de Pilo fue "no entendi" */
  lastWasUnsure: boolean;
  /** Soporte esta en horario */
  open: boolean;
}

export interface BotReply {
  text: string;
  /** Pasa la conversacion a una persona de soporte */
  handoff: boolean;
}

export const isUnsureReply = (body: string) => body.includes(UNSURE_MARK);

export function supportBotReply(input: BotInput): BotReply {
  const hello = input.first ? `¡Hola${input.firstName ? ` ${input.firstName}` : ''}! Soy Pilo 👋 ` : '';
  const human = (why: string) => ({
    handoff: true,
    text:
      `${hello}${why} Te comunico con una persona de soporte 🙋. ` +
      (input.open
        ? 'Te respondemos aquí mismo en unos minutos.'
        : 'Ahorita estamos fuera de horario (lunes a viernes de 9 a.m. a 6 p.m.); te respondemos en cuanto abramos.') +
      ' Mientras, cuéntanos con detalle qué necesitas.',
  });

  if (input.hasFile && !input.text.trim()) return human('Recibí tu archivo 📎.');
  if (wantsHuman(input.text)) return human('Claro.');
  const topic = matchTopic(input.text);
  if (topic) {
    return { handoff: false, text: `${hello}${topic.answer}\n\n¿Te sirvió? Si no, toca **${HUMAN_TOPIC}**.` };
  }
  // Dos veces sin entender: mejor que lo vea una persona
  if (input.lastWasUnsure) return human('Mejor que lo vea alguien del equipo.');
  return {
    handoff: false,
    text: `${hello}${UNSURE_MARK} 🤔. Elige uno de los temas de abajo o toca **${HUMAN_TOPIC}** y te atiende una persona.`,
  };
}
