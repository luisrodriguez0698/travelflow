import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { sanitizeItinerary } from './itinerary';
import type { Prisma } from '@prisma/client';
import { prismaBase } from './prisma';
import { getFileUrl } from './s3';
import { bookingDestination } from './booking-destination';
import { decrypt } from './encryption';
import { INITIAL_PAYMENT_REFS, initialPaymentAmount } from './initial-payment';
import { suggestedPayment } from './payment-allocation';
import { normalizePriceDisplay, priceBreakdown, showsItems, showsTotal } from './price-breakdown';
import { serviceAgenda } from './service-agenda';

// Portal del cliente: link unico por venta (token aleatorio) + PIN opcional (4
// ultimos digitos del telefono del cliente). Solo lectura y SOLO datos que el
// cliente debe ver: nunca costos, ganancias, proveedores ni notas internas.

const COOKIE_PREFIX = 'tf_trip_';
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

export function newShareToken() {
  return randomBytes(24).toString('base64url'); // 192 bits: imposible de adivinar
}

/** Ultimos 4 digitos del telefono (o null si no hay suficientes para usarlo de PIN). */
export function pinFromPhone(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export function portalCookieName(token: string) {
  return `${COOKIE_PREFIX}${token.slice(0, 16)}`;
}

/** Valor de la cookie de acceso: firma de token + PIN (cambia si cambian). */
export function portalCookieValue(token: string, pin: string) {
  const secret = process.env.NEXTAUTH_SECRET || 'travelflow';
  return createHmac('sha256', secret).update(`${token}:${pin}`).digest('base64url');
}

export function cookieMatches(value: string | undefined, token: string, pin: string) {
  if (!value) return false;
  const expected = Buffer.from(portalCookieValue(token, pin));
  const given = Buffer.from(value);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// ── Limite de intentos de PIN (memoria del servidor; un solo proceso en Railway) ──
const globalForPortal = globalThis as unknown as { portalAttempts?: Map<string, { count: number; until: number }> };
const attempts = (globalForPortal.portalAttempts ??= new Map());

export function attemptsBlocked(key: string): number {
  const entry = attempts.get(key);
  if (!entry) return 0;
  if (entry.until && entry.until > Date.now()) return Math.ceil((entry.until - Date.now()) / 60000);
  if (entry.until && entry.until <= Date.now()) attempts.delete(key);
  return 0;
}

export function registerFailedAttempt(key: string) {
  const entry = attempts.get(key) ?? { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.until = Date.now() + LOCK_MS;
    entry.count = 0;
  }
  attempts.set(key, entry);
  return MAX_ATTEMPTS - entry.count;
}

export function clearAttempts(key: string) {
  attempts.delete(key);
}

/** Venta con el link activo (o null). */
export function findSharedBooking(token: string) {
  if (!token || token.length < 20 || token.length > 64) return Promise.resolve(null);
  return prismaBase.booking.findFirst({
    where: { shareToken: token, shareEnabled: true, type: 'SALE' },
    select: {
      id: true,
      tenantId: true,
      clientId: true,
      sharePinRequired: true,
      client: { select: { phone: true, fullName: true } },
      tenant: { select: { name: true, logo: true, customDomain: true } },
    },
  });
}

export interface PortalTrip {
  token: string;
  destination: string | null;
  departureDate: string | null;
  past: boolean;
  pinRequired: boolean;
}

/**
 * Viajes del mismo cliente (mismo registro, no mismo telefono) que tienen el link
 * activo: los proximos primero (el mas cercano arriba) y luego los ya realizados.
 * Las canceladas no aparecen.
 */
export async function listClientTrips(tenantId: string, clientId: string): Promise<PortalTrip[]> {
  const rows = await prismaBase.booking.findMany({
    where: { tenantId, clientId, type: 'SALE', shareEnabled: true, shareToken: { not: null }, status: { not: 'CANCELLED' } },
    select: {
      shareToken: true,
      sharePinRequired: true,
      departureDate: true,
      returnDate: true,
      createdAt: true,
      destination: { select: { name: true } },
      items: {
        select: {
          type: true,
          flightDestination: true,
          direction: true,
          destination: { select: { name: true } },
          hotel: { select: { destination: { select: { name: true } } } },
        },
      },
    },
  });
  const now = Date.now();
  const trips = rows.map((b) => {
    const end = b.returnDate ?? b.departureDate;
    return {
      token: b.shareToken as string,
      destination: bookingDestination(b).name,
      departureDate: b.departureDate?.toISOString() ?? null,
      past: !!end && end.getTime() < now - 24 * 60 * 60 * 1000,
      pinRequired: b.sharePinRequired,
      sortKey: (b.departureDate ?? b.createdAt).getTime(),
    };
  });
  const upcoming = trips.filter((t) => !t.past).sort((x, y) => x.sortKey - y.sortKey);
  const past = trips.filter((t) => t.past).sort((x, y) => y.sortKey - x.sortKey);
  return [...upcoming, ...past].map(({ sortKey: _sortKey, ...t }) => t);
}

/** URL firmada de un archivo (logo/fotos) para el portal publico. */
export async function fileUrl(path: string | null | undefined) {
  if (!path) return null;
  try {
    return await getFileUrl(path, path.includes('/public/'));
  } catch {
    return null;
  }
}

export type PortalData = Awaited<ReturnType<typeof loadPortalData>>;

/** Datos del portal (solo lo que el cliente puede ver). Cuenta la visita. */
export async function loadPortalData(bookingId: string) {
  const b = await prismaBase.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { fullName: true } },
      tenant: { select: { name: true, logo: true, phone: true, email: true, address: true, policies: true } },
      destination: { select: { name: true, season: { select: { name: true } } } },
      payments: { orderBy: { paymentNumber: 'asc' } },
      passengers: { select: { name: true, type: true, isHolder: true } },
      items: TRIP_ITEMS,
    },
  });
  if (!b) return null;

  await prismaBase.booking.update({
    where: { id: b.id },
    data: { shareViews: { increment: 1 }, shareLastViewedAt: new Date() },
  });

  const cash = b.paymentType === 'CASH';
  const paid = cash ? b.totalPrice : (b.downPayment || 0) + b.payments.reduce((s, p) => s + (p.paidAmount || 0), 0);
  const total = b.totalPrice;
  const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
  const progress = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 100;


  const services = await tripServices(b.items);

  return {
    folio: b.id.slice(-8).toUpperCase(),
    agency: {
      name: b.tenant.name,
      logo: await fileUrl(b.tenant.logo),
      phone: b.tenant.phone,
      email: b.tenant.email,
      address: b.tenant.address,
      policies: b.tenant.policies,
    },
    clientName: b.client.fullName,
    destination: bookingDestination(b).name,
    departureDate: b.departureDate?.toISOString() ?? null,
    returnDate: b.returnDate?.toISOString() ?? null,
    paymentType: b.paymentType,
    total,
    downPayment: b.downPayment || 0,
    paid: Math.round(paid * 100) / 100,
    remaining,
    progress,
    // El plan de pagos es interno: al cliente solo le llega lo que pago y, si la
    // agencia lo deja, un pago sugerido (sin atrasos ni fechas pasadas)
    received: await receivedPayments(b),
    suggested:
      cash || !b.shareSuggestPayment || remaining <= 0.01
        ? null
        : suggestedPayment(b.payments.map((p) => ({ paymentNumber: p.paymentNumber, dueDate: p.dueDate.toISOString(), amount: p.amount, paidAmount: p.paidAmount || 0 }))),
    passengers: b.passengers.map((p) => ({ name: p.name, type: p.type, isHolder: p.isHolder })),
    // Itinerario dia por dia (validado de nuevo: solo texto plano)
    itinerary: sanitizeItinerary(b.itinerary),
    // Lo que pasa cada dia segun las fechas de los servicios (vuelos, hotel, tours)
    agenda: serviceAgenda(b.items, b.departureDate),
    ...services,
    accounts: await depositAccounts(b.tenantId),
  };
}

/** Dinero que de verdad entro (anticipo y abonos), como lo ve el cliente. */
async function receivedPayments(b: { id: string; tenantId: string; paymentType: string; totalPrice: number; downPayment: number; saleDate: Date }) {
  const initialRefs = Object.values(INITIAL_PAYMENT_REFS) as string[];
  const incomes = await prismaBase.bankTransaction.findMany({
    where: { bookingId: b.id, tenantId: b.tenantId, type: 'INCOME', status: 'ACTIVE', saleChargeId: null },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    select: { date: true, amount: true, reference: true },
  });
  const rows = incomes.map((t) => ({
    date: t.date.toISOString(),
    amount: t.amount,
    kind: (t.reference === INITIAL_PAYMENT_REFS.CASH ? 'contado' : initialRefs.includes(t.reference ?? '') ? 'anticipo' : 'abono') as
      | 'anticipo'
      | 'contado'
      | 'abono',
  }));
  // Anticipo que aun no entra a un banco: igual cuenta como pagado (con la fecha de la venta)
  const initial = initialPaymentAmount(b);
  if (initial > 0 && !incomes.some((t) => initialRefs.includes(t.reference ?? ''))) {
    rows.unshift({ date: b.saleDate.toISOString(), amount: initial, kind: b.paymentType === 'CASH' ? 'contado' : 'anticipo' });
  }
  return rows;
}

// ── Servicios del viaje (portal de la venta y cotizacion): solo lo que ve el cliente ──
const TRIP_ITEMS = {
  orderBy: { sortOrder: 'asc' as const },
  include: {
    destination: { select: { name: true } },
    hotel: {
      select: {
        name: true,
        stars: true,
        diamonds: true,
        plan: true,
        checkIn: true,
        checkOut: true,
        checkInNote: true,
        checkOutNote: true,
        idRequirement: true,
        includes: true,
        notIncludes: true,
        images: true,
        destination: { select: { name: true } },
      },
    },
  },
} satisfies Prisma.BookingItemFindManyArgs;
type TripItem = Prisma.BookingItemGetPayload<{ include: typeof TRIP_ITEMS.include }>;

async function tripServices(items: TripItem[]) {
  const hotels = await Promise.all(
    items
      .filter((i) => i.type === 'HOTEL' && i.hotel)
      .map(async (i) => ({
        name: i.hotel!.name,
        destination: i.hotel!.destination?.name ?? i.destination?.name ?? null,
        stars: i.hotel!.stars,
        diamonds: i.hotel!.diamonds,
        plan: i.plan || i.hotel!.plan || null,
        roomType: i.roomType || null,
        nights: i.numNights || null,
        adults: i.numAdults || 0,
        children: i.numChildren || 0,
        reservationNumber: i.reservationNumber || null,
        // Fechas de la estancia (Entrada / Salida de esta habitacion)
        stayFrom: i.checkIn?.toISOString() ?? null,
        stayTo: i.checkOut?.toISOString() ?? null,
        checkIn: i.hotel!.checkIn || null,
        checkOut: i.hotel!.checkOut || null,
        checkInNote: i.hotel!.checkInNote,
        checkOutNote: i.hotel!.checkOutNote,
        idRequirement: i.hotel!.idRequirement,
        includes: i.hotel!.includes,
        notIncludes: i.hotel!.notIncludes,
        images: (await Promise.all(i.hotel!.images.slice(0, 10).map(fileUrl))).filter(Boolean) as string[],
      }))
  );

  return {
    hotels,
    flights: items
      .filter((i) => i.type === 'FLIGHT')
      .map((i) => ({
        airline: i.airline,
        flightNumber: i.flightNumber,
        origin: i.origin,
        destination: i.flightDestination,
        departureTime: i.departureTime?.toISOString() ?? null,
        arrivalTime: i.arrivalTime?.toISOString() ?? null,
        direction: i.direction,
        flightClass: i.flightClass,
        // Horas guardadas sin fecha: la fecha del vuelo es serviceDate / returnServiceDate
        date: i.serviceDate?.toISOString() ?? null,
        returnDate: i.returnServiceDate?.toISOString() ?? null,
        returnDepartureTime: i.returnDepartureTime?.toISOString() ?? null,
        returnArrivalTime: i.returnArrivalTime?.toISOString() ?? null,
        returnFlightNumber: i.returnFlightNumber,
      })),
    tours: items
      .filter((i) => i.type === 'TOUR')
      .map((i) => ({ name: i.tourName || i.description || 'Tour', date: i.tourDate?.toISOString() ?? null, people: i.numPeople || null })),
    transfers: items
      .filter((i) => i.type === 'TRANSFER')
      .map((i) => ({
        type: i.transportType,
        origin: i.origin,
        destination: i.flightDestination,
        direction: i.direction,
        departureTime: i.departureTime?.toISOString() ?? null,
        date: i.serviceDate?.toISOString() ?? null,
        returnDate: i.returnServiceDate?.toISOString() ?? null,
        people: i.numPeople || null,
      })),
  };
}

/** Cuentas para depositar (solo las marcadas como visibles para clientes) */
async function depositAccounts(tenantId: string) {
  const accounts = await prismaBase.bankAccount.findMany({
    where: { tenantId, isActive: true, showToClients: true },
    select: { bankName: true, referenceName: true, accountNumber: true, cardNumber: true, clabe: true },
    orderBy: { referenceName: 'asc' },
  });
  return accounts.map((a) => ({
    bankName: a.bankName,
    holder: a.referenceName,
    accountNumber: safeDecrypt(a.accountNumber),
    cardNumber: a.cardNumber ? safeDecrypt(a.cardNumber) : null,
    clabe: a.clabe ? safeDecrypt(a.clabe) : null,
  }));
}

// ── Cotizacion compartida (/c/<token>) ──

/** Cotizacion (o venta que salio de ella) con el link activo. */
export function findSharedQuote(token: string) {
  if (!token || token.length < 20 || token.length > 64) return Promise.resolve(null);
  return prismaBase.booking.findFirst({
    where: { shareToken: token, shareEnabled: true },
    select: { id: true, type: true, status: true, tenantId: true, tenant: { select: { customDomain: true } } },
  });
}

export type QuoteData = NonNullable<Awaited<ReturnType<typeof loadQuoteData>>>;

/** Datos de la cotizacion para el cliente: NUNCA costos, ganancia, proveedor ni notas internas de servicios. */
export async function loadQuoteData(bookingId: string) {
  const b = await prismaBase.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { fullName: true } },
      tenant: { select: { name: true, logo: true, phone: true, email: true, policies: true } },
      destination: { select: { name: true, description: true } },
      payments: { orderBy: { paymentNumber: 'asc' }, select: { paymentNumber: true, dueDate: true, amount: true } },
      items: TRIP_ITEMS,
    },
  });
  if (!b) return null;
  const agent = b.createdBy
    ? await prismaBase.user.findFirst({ where: { id: b.createdBy, tenantId: b.tenantId }, select: { name: true, phone: true, avatar: true } })
    : null;
  const services = await tripServices(b.items);
  const dest = bookingDestination(b);
  // Precio por servicio solo si la cotizacion lo pide (si no, ni se envia)
  const priceDisplay = normalizePriceDisplay(b.priceDisplay);
  const prices = showsItems(priceDisplay) ? priceBreakdown(b.items.map((i) => ({ ...i, hotelName: i.hotel?.name ?? null }))) : [];
  return {
    folio: b.id.slice(-8).toUpperCase(),
    agency: {
      name: b.tenant.name,
      logo: await fileUrl(b.tenant.logo),
      phone: b.tenant.phone,
      email: b.tenant.email,
      policies: b.tenant.policies,
    },
    agent: agent ? { name: agent.name?.trim() || null, phone: agent.phone || null, avatar: agent.avatar || null } : null,
    clientName: b.client.fullName,
    destination: dest.name,
    destinationDescription: b.destination?.description?.trim() || null,
    departureDate: b.departureDate?.toISOString() ?? null,
    returnDate: b.returnDate?.toISOString() ?? null,
    adults: b.numAdults,
    children: b.numChildren,
    total: b.totalPrice,
    // Si es false el cliente ve el precio de cada servicio en lugar del total
    showTotal: showsTotal(priceDisplay) || prices.length === 0,
    prices,
    paymentType: b.paymentType,
    downPayment: b.downPayment || 0,
    paymentFrequency: b.paymentFrequency,
    payments: b.payments.map((p) => ({ number: p.paymentNumber, dueDate: p.dueDate.toISOString(), amount: p.amount })),
    expirationDate: b.expirationDate?.toISOString() ?? null,
    notes: b.notes?.trim() || null,
    acceptedAt: b.quoteAcceptedAt?.toISOString() ?? null,
    acceptedName: b.quoteAcceptedName ?? null,
    signed: Boolean(b.quoteSignature),
    // Itinerario dia por dia (validado de nuevo: solo texto plano)
    itinerary: sanitizeItinerary(b.itinerary),
    // Lo que pasa cada dia segun las fechas de los servicios (vuelos, hotel, tours)
    agenda: serviceAgenda(b.items, b.departureDate),
    ...services,
    accounts: await depositAccounts(b.tenantId),
  };
}

function safeDecrypt(value: string) {
  try {
    return decrypt(value);
  } catch {
    return null;
  }
}
