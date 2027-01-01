// Mensajes de temporada: lo que Pilo le desea a cada agencia (para el equipo)
// y la postal que la agencia puede compartir con sus clientes en redes.
// La postal para clientes habla como la agencia (nunca como Pilo ni NIIX).

import { mexicoMonthDay, type SeasonId } from './seasonal';

export type CardAudience = 'team' | 'clients';

interface SeasonCopy {
  /** Titulo grande de la postal (years: los que cumple la agencia en su aniversario). */
  title: (year: number, years: number) => string;
  /** Frase corta bajo el saludo del inicio. {agencia} = nombre de la agencia, {años} = "3 años". */
  short: string;
  /** De Pilo para el equipo de la agencia. */
  team: string[];
  /** De la agencia para sus clientes (para redes). */
  clients: string[];
}

export const SEASON_COPY: Record<SeasonId, SeasonCopy> = {
  navidad: {
    title: () => '¡Felices fiestas!',
    short: '¡Felices fiestas, equipo de {agencia}! 🎄',
    team: [
      'Gracias por cada viaje que hicieron posible este año, {agencia}. Que estas fiestas les regalen descanso, risas y muchos abrazos. ¡Nos vemos en el próximo despegue!',
      'Este año, {agencia} llevó sueños a muchos destinos. Que esta Navidad sea su turno de disfrutar: con la familia, sin pendientes y con el corazón contento.',
      'Detrás de cada viajero feliz hubo alguien de {agencia} cuidando cada detalle. ¡Feliz Navidad! Que la magia de estas fechas les acompañe todo el año.',
      'Que esta Navidad llegue cargada de buenos momentos, {agencia}. Gracias por volar con nosotros: lo mejor del viaje apenas comienza.',
    ],
    clients: [
      'Gracias por dejarnos ser parte de tus viajes este año. Que esta Navidad llegue llena de paz, amor y nuevos destinos por descubrir. ¡Felices fiestas!',
      'Los mejores recuerdos se viven en compañía. Te deseamos una Navidad llena de momentos para atesorar y un año con muchos viajes por delante.',
      'Que la magia de la Navidad te acompañe a donde vayas. Gracias por confiar en nosotros para cada aventura. ¡Felices fiestas!',
    ],
  },
  'anio-nuevo': {
    title: (year) => `¡Feliz ${year}!`,
    short: '¡Feliz año nuevo, {agencia}! 🥂',
    team: [
      'Un año nuevo es un boleto en blanco, {agencia}. Que este venga con más viajeros felices, metas cumplidas y destinos increíbles. ¡A despegar!',
      'Brindamos por {agencia}: por lo que lograron y por todo lo que viene. Que este año sea el mejor vuelo hasta ahora.',
      'Nuevo año, nuevas rutas. Que {agencia} siga llevando sonrisas a cada rincón del mundo. ¡Feliz año nuevo!',
    ],
    clients: [
      'Que este año nuevo esté lleno de destinos por conocer y recuerdos por crear. Gracias por viajar con nosotros. ¡Feliz año nuevo!',
      'Brindamos por ti y por todos los viajes que vienen. Que este año te lleve a donde siempre soñaste.',
      'Doce meses, cientos de posibilidades. ¿A dónde te llevamos este año? ¡Feliz año nuevo!',
    ],
  },
  amor: {
    title: () => '¡Feliz día del amor y la amistad!',
    short: '¡Feliz 14 de febrero, {agencia}! 💝',
    team: [
      'Hoy celebramos el cariño con que {agencia} cuida a cada viajero. Ese amor por los detalles se nota en cada viaje. ¡Feliz día del amor y la amistad!',
      'Los mejores viajes se comparten. Gracias, {agencia}, por crear tantos momentos especiales para parejas, amigos y familias. 💕',
      'Que hoy les sobren los abrazos y las buenas noticias, {agencia}. ¡Feliz día del amor y la amistad!',
    ],
    clients: [
      'El amor y la amistad se celebran mejor viajando juntos. ¡Feliz 14 de febrero! ¿A dónde te gustaría escaparte con quien más quieres?',
      'Gracias por dejarnos ser parte de tus historias favoritas. ¡Feliz día del amor y la amistad! 💕',
      'Hay lugares que se disfrutan el doble en buena compañía. ¡Feliz 14 de febrero!',
    ],
  },
  madres: {
    title: () => '¡Feliz día de las madres!',
    short: '¡Feliz 10 de mayo a las mamás de {agencia}! 🌷',
    team: [
      'Un abrazo enorme a todas las mamás de {agencia}: gracias por todo lo que dan, en casa y en cada viaje que organizan. ¡Feliz día!',
      'Hoy celebramos a las mamás que hacen equipo en {agencia} y a las mamás de todo el equipo. ¡Que su día esté lleno de amor!',
    ],
    clients: [
      'A todas las mamás que nos han confiado sus viajes: gracias por inspirarnos. ¡Feliz día de las madres! 🌷',
      'Mamá se merece el mundo… y nosotros te ayudamos a mostrárselo. ¡Feliz 10 de mayo!',
      'Hoy celebramos a quien nos enseñó a soñar en grande. ¡Feliz día de las madres!',
    ],
  },
  patrias: {
    title: () => '¡Viva México!',
    short: '¡Viva México, {agencia}! 🇲🇽',
    team: [
      'México es de los destinos más bonitos del mundo, y {agencia} ayuda a descubrirlo. ¡Felices fiestas patrias!',
      'Que estas fiestas patrias vengan con pozole, buena música y mucho orgullo, {agencia}. ¡Viva México!',
    ],
    clients: [
      'De playas a pueblos mágicos: México tiene todo para enamorarte. ¡Felices fiestas patrias! 🇲🇽',
      'Orgullosos de nuestra tierra y de mostrarte lo mejor de ella. ¡Viva México!',
    ],
  },
  muertos: {
    title: () => '¡Feliz Día de Muertos!',
    short: 'Un Día de Muertos lleno de recuerdos, {agencia} 🌼',
    team: [
      'Hoy recordamos con cariño a quienes ya no están y celebramos todo lo que nos dejaron. Un abrazo, {agencia}, en este Día de Muertos.',
      'Que el camino de cempasúchil ilumine sus recuerdos más bonitos, {agencia}. ¡Feliz Día de Muertos!',
    ],
    clients: [
      'Una tradición que celebra la vida y el recuerdo. ¡Feliz Día de Muertos! 🌼',
      'Hay viajes que se hacen con el corazón. Hoy recordamos con cariño a quienes nos acompañan desde el recuerdo.',
    ],
  },
  aniversario: {
    title: (_year, years) => (years === 1 ? '¡Feliz primer aniversario!' : `¡Felices ${years} años!`),
    short: '¡Felicidades por {años}, {agencia}! 🎉',
    team: [
      'Cada viaje que organizaron es parte de esta historia, {agencia}. Gracias por estos {años}: lo mejor todavía está por despegar.',
      '{años} llevando sueños a todos lados. ¡Felicidades, equipo de {agencia}! Que vengan muchos aniversarios más y muchos viajeros felices.',
      'Hoy celebramos {años} de {agencia}: de clientes que regresan, de destinos nuevos y de un equipo que hace que todo salga bien. ¡Felicidades!',
    ],
    clients: [
      'Hoy cumplimos {años} y lo celebramos contigo. Gracias por confiarnos tus viajes y por dejarnos ser parte de tus mejores recuerdos. ¡Vamos por muchos más!',
      '{años} haciendo realidad viajes increíbles gracias a ti. ¡Gracias por viajar con nosotros! Lo mejor está por venir ✈️',
      'Celebramos {años} de historias, destinos y sonrisas. Nada de esto sería posible sin ti. ¡Gracias por elegirnos!',
    ],
  },
};

/** Hash pequeño y estable (cada agencia ve "su" mensaje). */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Año que se celebra (en año nuevo, el 31 de diciembre ya cuenta el siguiente). */
export function seasonYear(season: SeasonId, date: Date): number {
  const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(date));
  const [month] = mexicoMonthDay(date);
  return season === 'anio-nuevo' && month === 12 ? year + 1 : year;
}

const yearsText = (years: number) => `${years} ${years === 1 ? 'año' : 'años'}`;
const fill = (text: string, agency: string, years = 0) => text.replace(/\{agencia\}/g, agency || 'tu agencia').replace(/\{años\}/g, yearsText(years));

/** Mensaje de la agencia para esa temporada: fijo por agencia y año (el siguiente año cambia). */
export function seasonMessage(season: SeasonId, audience: CardAudience, agencyId: string, agency: string, year: number, years = 0): string {
  const list = SEASON_COPY[season][audience];
  return fill(list[hash(`${agencyId}|${season}|${year}|${audience}`) % list.length], agency, years);
}

// ── Fin de año: resumen del año + deseo tipo galleta de la suerte ──

/** Temporadas que cierran el año: la postal del equipo lleva su resumen. */
export const RECAP_SEASONS: SeasonId[] = ['navidad', 'anio-nuevo'];

/** Año que se resume: en Navidad el que corre; en año nuevo, el que acaba de terminar. */
export const recapYearFor = (season: SeasonId, year: number) => (season === 'anio-nuevo' ? year - 1 : year);

export interface SeasonRecap {
  year: number;
  trips: number;
  clients: number;
  destinations: number;
  topDestination: string | null;
}

const FORTUNES = [
  'que tu agenda se llene de salidas y tu bandeja de clientes felices.',
  'que cada cotización que mandes regrese con un "¡sí, lo quiero!".',
  'que los vuelos salgan a tiempo y las maletas lleguen completas.',
  'que tus clientes regresen con fotos increíbles… y te recomienden con todos.',
  'que este año descubras destinos nuevos para enamorar a tus viajeros.',
  'que tus metas despeguen y aterricen justo donde las soñaste.',
  'que haya muchas lunas de miel, viajes en familia y aventuras por organizar.',
  'que los pagos lleguen puntuales y las reservaciones sobren.',
  'que el próximo viaje que organices sea también el tuyo.',
  'que cada día de trabajo se sienta como el primer día de vacaciones.',
];

/** Deseo para el año que viene: uno por agencia y año (como galleta de la suerte). */
export function seasonFortune(agencyId: string, nextYear: number): string {
  return `Para ${nextYear}, ${FORTUNES[hash(`${agencyId}|fortune|${nextYear}`) % FORTUNES.length]}`;
}

/** El resumen solo se usa si hubo actividad: sin ventas queda el mensaje normal. */
export const hasRecap = (recap: SeasonRecap | null | undefined): recap is SeasonRecap => !!recap && recap.trips > 0;

/**
 * Logro del año en una sola linea, sin ceros: "19 viajes y 17 clientes felices en 2026".
 * (Los numeros chicos o en cero no lucen en una postal; aqui solo va lo que si hubo.)
 */
export function recapHighlight(recap: SeasonRecap): string {
  const n = (v: number) => v.toLocaleString('es-MX');
  const trips = `${n(recap.trips)} ${recap.trips === 1 ? 'viaje' : 'viajes'}`;
  const clients = recap.clients > 0 ? `${n(recap.clients)} ${recap.clients === 1 ? 'cliente feliz' : 'clientes felices'}` : null;
  return `${clients ? `${trips} y ${clients}` : `${trips} hechos realidad`} en ${recap.year}`;
}

export function seasonShort(season: SeasonId, agency: string, years = 0): string {
  return fill(SEASON_COPY[season].short, agency, years);
}

export function seasonTitle(season: SeasonId, year: number, years = 0): string {
  return SEASON_COPY[season].title(year, years);
}
