// Reglas y textos de Prospectos (sin dependencias de servidor: se usa en API y en UI)

export const LEAD_STAGES = {
  NEW: { label: 'Nuevo', hint: 'Llegó y nadie le ha escrito', dot: 'bg-sky-500', tone: 'text-sky-700 dark:text-sky-300', bg: 'bg-sky-500/10' },
  CONTACTED: { label: 'Contactado', hint: 'Ya se le escribió o llamó', dot: 'bg-indigo-500', tone: 'text-indigo-700 dark:text-indigo-300', bg: 'bg-indigo-500/10' },
  QUOTED: { label: 'Cotizado', hint: 'Ya tiene cotización', dot: 'bg-violet-500', tone: 'text-violet-700 dark:text-violet-300', bg: 'bg-violet-500/10' },
  TO_BOOK: { label: 'Por apartar', hint: 'Dijo que sí, falta que pague el apartado', dot: 'bg-amber-500', tone: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-500/10' },
  WON: { label: 'Vendido', hint: 'Ya tiene venta registrada', dot: 'bg-emerald-500', tone: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-500/10' },
  LOST: { label: 'Perdido', hint: 'No compró', dot: 'bg-slate-400', tone: 'text-slate-600 dark:text-slate-300', bg: 'bg-slate-500/10' },
} as const;
export type LeadStage = keyof typeof LEAD_STAGES;
export const STAGE_ORDER: LeadStage[] = ['NEW', 'CONTACTED', 'QUOTED', 'TO_BOOK', 'WON', 'LOST'];
/** Etapas en las que el prospecto sigue vivo */
export const OPEN_STAGES: LeadStage[] = ['NEW', 'CONTACTED', 'QUOTED', 'TO_BOOK'];
export const isLeadStage = (v: unknown): v is LeadStage => typeof v === 'string' && v in LEAD_STAGES;

export const LEAD_SOURCES = {
  LANDING: { label: 'Página web' },
  WHATSAPP: { label: 'WhatsApp' },
  FACEBOOK: { label: 'Facebook' },
  INSTAGRAM: { label: 'Instagram' },
  REFERRAL: { label: 'Recomendación' },
  OFFICE: { label: 'Oficina' },
  CAMPAIGN: { label: 'Campaña de WhatsApp' },
  OTHER: { label: 'Otro' },
} as const;
export type LeadSource = keyof typeof LEAD_SOURCES;
export const isLeadSource = (v: unknown): v is LeadSource => typeof v === 'string' && v in LEAD_SOURCES;

export const LOST_REASONS = {
  PRICE: { label: 'Precio' },
  DATES: { label: 'Fechas / disponibilidad' },
  COMPETITOR: { label: 'Se fue con otra agencia' },
  NO_REPLY: { label: 'Ya no respondió' },
  NOT_NOW: { label: 'Lo deja para después' },
  OTHER: { label: 'Otro' },
} as const;
export type LostReason = keyof typeof LOST_REASONS;
export const isLostReason = (v: unknown): v is LostReason => typeof v === 'string' && v in LOST_REASONS;

export const ACTIVITY_TYPES = {
  CREATED: { label: 'Alta' },
  NOTE: { label: 'Nota' },
  CALL: { label: 'Llamada' },
  WHATSAPP: { label: 'WhatsApp' },
  STAGE: { label: 'Etapa' },
  ASSIGN: { label: 'Asignación' },
  QUOTE: { label: 'Cotización' },
  SALE: { label: 'Venta' },
  VIEW: { label: 'Vio la cotización' },
  ACCEPT: { label: 'Quiere apartar' },
} as const;
export type LeadActivityType = keyof typeof ACTIVITY_TYPES;
/** Lo que una persona puede registrar a mano en la linea de tiempo */
export const MANUAL_ACTIVITY: LeadActivityType[] = ['NOTE', 'CALL', 'WHATSAPP'];

/** Folio corto para reconocer al prospecto (p. ej. en el WhatsApp de la landing) */
export const leadFolio = (id: string) => `P-${id.slice(-5).toUpperCase()}`;

export interface LeadListItem {
  id: string;
  folio: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  source: LeadSource;
  stage: LeadStage;
  destination: string | null;
  travelFrom: string | null;
  travelTo: string | null;
  adults: number | null;
  children: number | null;
  budget: number | null;
  notes: string | null;
  assignedTo: string | null;
  nextActionAt: string | null;
  nextActionNote: string | null;
  lostReason: LostReason | null;
  lostNote: string | null;
  clientId: string | null;
  whatsappOptIn: boolean;
  quotes: number;
  sales: number;
  /** Monto de la cotizacion/venta mas reciente (para ver cuanto hay en juego) */
  amount: number | null;
  stageChangedAt: string;
  lastActivityAt: string;
  createdAt: string;
}

export interface LeadActivityItem {
  id: string;
  type: LeadActivityType;
  body: string;
  actorName: string | null;
  createdAt: string;
}

export interface LeadBooking {
  id: string;
  type: 'SALE' | 'QUOTATION';
  folio: string;
  totalPrice: number;
  status: string;
  destination: string | null;
  createdAt: string;
  /** Veces que el cliente abrio el link de la cotizacion */
  views: number;
  lastViewedAt: string | null;
  /** El cliente presiono "Quiero apartar" */
  acceptedAt: string | null;
  expirationDate: string | null;
  /** Link de la cotizacion para el cliente (si esta activo) */
  shareUrl: string | null;
}

export interface LeadDetail extends LeadListItem {
  activities: LeadActivityItem[];
  bookings: LeadBooking[];
}
