import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prismaBase as db } from './prisma';
import { CHAT_FORWARDED_PATH, directKey, refToken } from './chat-shared';

// Agencia de demostracion: datos ficticios con fechas relativas a hoy, para que el
// boton "Ver demo" muestre el sistema vivo (cobros vencidos, viajes proximos...).
// Es de solo lectura (lo bloquea middleware.ts). Se recrea desde /admin y cada noche.
// Los correos usan example.com (dominio reservado): nunca se le manda nada a nadie.

export const DEMO_USER_EMAIL = 'demo@travelflow.app';
/** Compañeros de ejemplo (para que el chat del equipo se vea vivo). Nunca inician sesión. */
const DEMO_TEAM = [
  { email: 'luis.demo@example.com', name: 'Luis Mendoza' },
  { email: 'sofia.demo@example.com', name: 'Sofía Reyes' },
  { email: 'marco.demo@example.com', name: 'Marco Ibarra' },
];
const DAY = 86_400_000;

function at(days: number, hour = 12): Date {
  const d = new Date(Date.now() + days * DAY);
  d.setUTCHours(hour + 6, 0, 0, 0); // mediodia en Mexico
  return d;
}

const CLIENTS = [
  { fullName: 'Mariana López Hernández', phone: '+52 5512345601', birth: 0 },
  { fullName: 'Carlos Ramírez Torres', phone: '+52 5512345602', birth: 3 },
  { fullName: 'Sofía Martínez Ruiz', phone: '+52 5512345603', birth: null, passport: 'G48213371', passportDays: 40 },
  { fullName: 'Jorge Castillo Vega', phone: '+52 5512345604', birth: null },
  { fullName: 'Fernanda Díaz Morales', phone: '+52 5512345605', birth: 12 },
  { fullName: 'Ricardo Flores Medina', phone: '+52 5512345606', birth: null },
  { fullName: 'Valeria Gómez Ortiz', phone: '+52 5512345607', birth: null, passport: 'G55120984', passportDays: 2400 },
  { fullName: 'Luis Hernández Cruz', phone: '+52 5512345608', birth: null },
  { fullName: 'Daniela Pérez Silva', phone: '+52 5512345609', birth: 20 },
  { fullName: 'Alejandro Navarro Ríos', phone: '+52 5512345610', birth: null },
];

/** Borra la agencia demo (si existe) y la crea de nuevo con datos frescos. */
export async function resetDemoTenant(): Promise<{ tenantId: string }> {
  const old = await db.tenant.findMany({ where: { isDemo: true }, select: { id: true } });
  for (const t of old) {
    await db.$transaction([
      db.supplierPayment.deleteMany({ where: { tenantId: t.id } }),
      db.booking.deleteMany({ where: { tenantId: t.id } }),
      db.subscriptionReminder.deleteMany({ where: { tenantId: t.id } }),
      db.tenant.delete({ where: { id: t.id } }),
    ]);
  }
  // Por si quedo un usuario demo suelto
  await db.user.deleteMany({ where: { email: { in: [DEMO_USER_EMAIL, ...DEMO_TEAM.map((m) => m.email)] } } });

  const tenant = await db.tenant.create({
    data: {
      name: 'Viajes Aurora (demo)',
      email: 'contacto@example.com',
      phone: '+52 5598765432',
      address: 'Av. Reforma 123, Ciudad de México',
      isDemo: true,
    },
  });
  const tenantId = tenant.id;
  const user = await db.user.create({
    data: {
      email: DEMO_USER_EMAIL,
      // Nadie usa esta contraseña: la demo entra con su propio boton
      password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
      name: 'Ana (demo)',
      tenantId,
      role: 'ADMIN',
    },
  });
  const by = user.id;

  // Bancos
  const bank = await db.bankAccount.create({
    data: { tenantId, bankName: 'BBVA', accountNumber: '0123456789', accountType: 'DEBITO', referenceName: 'Cuenta principal', initialBalance: 120000, currentBalance: 120000, shared: true, showToClients: true, createdBy: by },
  });
  const cash = await db.bankAccount.create({
    data: { tenantId, bankName: 'Efectivo', accountNumber: 'CAJA', accountType: 'DEBITO', referenceName: 'Caja de la oficina', initialBalance: 15000, currentBalance: 15000, shared: true, createdBy: by },
  });
  const balance: Record<string, number> = { [bank.id]: 120000, [cash.id]: 15000 };
  const money = async (accountId: string, type: 'INCOME' | 'EXPENSE', amount: number, description: string, date: Date, extra: { bookingId?: string; reference?: string; category?: string; paymentMethod?: string } = {}) => {
    balance[accountId] += type === 'INCOME' ? amount : -amount;
    return db.bankTransaction.create({ data: { tenantId, bankAccountId: accountId, type, amount, description, date, createdBy: by, ...extra } });
  };

  // Catalogo
  const season = await db.season.create({ data: { tenantId, name: 'Verano', color: '#F59E0B', createdBy: by } });
  const dest = async (name: string) => db.destination.create({ data: { tenantId, name, seasonId: season.id, createdBy: by } });
  const [cancun, vallarta, oaxaca, europa] = await Promise.all([dest('Cancún'), dest('Puerto Vallarta'), dest('Oaxaca'), dest('Europa: Madrid y París')]);

  const supplier = async (name: string, serviceType: string) => db.supplier.create({ data: { tenantId, name, phone: '+52 5511112222', email: `${name.toLowerCase().replace(/\W+/g, '')}@example.com`, serviceType, createdBy: by } });
  const [hotelCo, tourCo, airCo] = await Promise.all([supplier('Hoteles del Caribe', 'HOTEL'), supplier('Tours Oaxaca', 'TOUR'), supplier('Mayorista Global', 'OTRO')]);

  // Clientes
  const now = new Date();
  const clients = [];
  for (const [i, c] of CLIENTS.entries()) {
    const birth = c.birth === null ? null : new Date(Date.UTC(1985 + i, now.getUTCMonth(), Math.min(28, now.getUTCDate() + c.birth)));
    clients.push(
      await db.client.create({
        data: {
          tenantId,
          fullName: c.fullName,
          phone: c.phone,
          email: `cliente${i + 1}@example.com`,
          birthDate: birth,
          passport: c.passport ?? null,
          passportExpiresAt: c.passportDays ? at(c.passportDays) : null,
          createdBy: by,
          createdAt: at(-120 + i * 8),
        },
      }),
    );
  }

  // Ventas
  type Sale = { client: number; dest: { id: string; name: string }; supplierId: string; total: number; net: number; saleDays: number; dep: number; nights: number; type?: 'CASH' | 'CREDIT'; down?: number; plan?: { days: number; paid: boolean }[]; supplierPaid?: number };
  const sales: Sale[] = [
    { client: 0, dest: cancun, supplierId: hotelCo.id, total: 38500, net: 31000, saleDays: -60, dep: 25, nights: 5, type: 'CREDIT', down: 8500, plan: [{ days: -30, paid: true }, { days: -15, paid: true }, { days: -3, paid: false }, { days: 12, paid: false }], supplierPaid: 15000 },
    { client: 1, dest: vallarta, supplierId: hotelCo.id, total: 26400, net: 21500, saleDays: -40, dep: 6, nights: 4, type: 'CREDIT', down: 6400, plan: [{ days: -20, paid: true }, { days: -6, paid: false }, { days: 0, paid: false }], supplierPaid: 21500 },
    { client: 2, dest: europa, supplierId: airCo.id, total: 142000, net: 118000, saleDays: -90, dep: 55, nights: 12, type: 'CREDIT', down: 30000, plan: [{ days: -60, paid: true }, { days: -30, paid: true }, { days: 0, paid: false }, { days: 30, paid: false }], supplierPaid: 60000 },
    { client: 3, dest: oaxaca, supplierId: tourCo.id, total: 14800, net: 11200, saleDays: -25, dep: 1, nights: 3, type: 'CASH', supplierPaid: 11200 },
    { client: 4, dest: cancun, supplierId: hotelCo.id, total: 31200, net: 25400, saleDays: -70, dep: -8, nights: 4, type: 'CASH', supplierPaid: 25400 },
    { client: 5, dest: vallarta, supplierId: hotelCo.id, total: 22900, net: 18300, saleDays: -10, dep: 40, nights: 4, type: 'CREDIT', down: 5000, plan: [{ days: 5, paid: false }, { days: 20, paid: false }, { days: 35, paid: false }] },
    { client: 6, dest: europa, supplierId: airCo.id, total: 98000, net: 82000, saleDays: -5, dep: 90, nights: 10, type: 'CREDIT', down: 20000, plan: [{ days: 10, paid: false }, { days: 40, paid: false }, { days: 70, paid: false }] },
  ];

  let folio = 1001;
  const saleRefs: { id: string; label: string }[] = [];
  for (const s of sales) {
    const client = clients[s.client];
    const credit = s.type === 'CREDIT';
    const n = s.plan?.length ?? 0;
    const each = credit && n ? Math.round(((s.total - (s.down ?? 0)) / n) * 100) / 100 : 0;
    const allPaid = !credit || (s.plan ?? []).every((p) => p.paid);
    const booking = await db.booking.create({
      data: {
        tenantId,
        clientId: client.id,
        destinationId: s.dest.id,
        supplierId: s.supplierId,
        totalPrice: s.total,
        netCost: s.net,
        paymentType: credit ? 'CREDIT' : 'CASH',
        downPayment: s.down ?? 0,
        numberOfPayments: credit ? n : 1,
        saleDate: at(s.saleDays),
        departureDate: at(s.dep),
        returnDate: at(s.dep + s.nights),
        numAdults: 2,
        numNights: s.nights,
        status: s.dep + s.nights < 0 && allPaid ? 'COMPLETED' : 'ACTIVE',
        reservationNumber: `AUR-${folio++}`,
        shareEnabled: true,
        shareToken: crypto.randomBytes(16).toString('hex'),
        sharePinRequired: false,
        createdBy: by,
      },
    });
    saleRefs.push({ id: booking.id, label: `${client.fullName.split(' ').slice(0, 2).join(' ')} · ${booking.reservationNumber}` });
    await db.bookingPassenger.createMany({
      data: [
        { bookingId: booking.id, name: client.fullName, type: 'ADULT', isHolder: true },
        { bookingId: booking.id, name: 'Acompañante', type: 'ADULT' },
      ],
    });
    if (credit) {
      await money(bank.id, 'INCOME', s.down ?? 0, `Anticipo - ${client.fullName}`, at(s.saleDays), { bookingId: booking.id, reference: 'Anticipo de venta', paymentMethod: 'TRANSFER' });
      for (const [i, p] of (s.plan ?? []).entries()) {
        await db.paymentPlan.create({
          data: {
            bookingId: booking.id,
            paymentNumber: i + 1,
            dueDate: at(p.days),
            amount: each,
            status: p.paid ? 'PAID' : 'PENDING', // vencido = pendiente con fecha pasada (asi lo lee todo el sistema)
            paidAmount: p.paid ? each : 0,
            paidDate: p.paid ? at(p.days) : null,
          },
        });
        if (p.paid) await money(i % 2 ? cash.id : bank.id, 'INCOME', each, `Abono venta - ${client.fullName} - ${s.dest.name}`, at(p.days), { bookingId: booking.id, paymentMethod: i % 2 ? 'CASH' : 'TRANSFER' });
      }
    } else {
      await money(bank.id, 'INCOME', s.total, `Pago de contado - ${client.fullName}`, at(s.saleDays), { bookingId: booking.id, reference: 'Pago de contado', paymentMethod: 'CARD' });
    }
    if (s.supplierPaid) {
      const tx = await money(bank.id, 'EXPENSE', s.supplierPaid, 'Pago a proveedor', at(s.saleDays + 2), { bookingId: booking.id });
      await db.supplierPayment.create({
        data: { tenantId, bookingId: booking.id, supplierId: s.supplierId, bankAccountId: bank.id, bankTransactionId: tx.id, amount: s.supplierPaid, date: at(s.saleDays + 2), createdBy: by },
      });
    } else {
      await db.booking.update({ where: { id: booking.id }, data: { supplierDeadline: at(2) } });
    }
  }

  // Cotizaciones
  const quotes = [
    { client: 7, dest: cancun, total: 29800, days: -2, accepted: true, views: 3 },
    { client: 8, dest: oaxaca, total: 17600, days: -4, accepted: false, views: 2 },
    { client: 9, dest: europa, total: 118000, days: -1, accepted: false, views: 0 },
  ];
  for (const q of quotes) {
    await db.booking.create({
      data: {
        tenantId,
        clientId: clients[q.client].id,
        destinationId: q.dest.id,
        totalPrice: q.total,
        netCost: Math.round(q.total * 0.82),
        paymentType: 'CREDIT',
        type: 'QUOTATION',
        saleDate: at(q.days),
        departureDate: at(60),
        returnDate: at(65),
        numAdults: 2,
        numNights: 5,
        expirationDate: at(7),
        shareEnabled: true,
        shareToken: crypto.randomBytes(16).toString('hex'),
        sharePinRequired: false,
        shareViews: q.views,
        shareLastViewedAt: q.views ? at(-1) : null,
        quoteAcceptedAt: q.accepted ? at(-1) : null,
        createdBy: by,
      },
    });
  }

  // Prospectos
  const leads = [
    { fullName: 'Paola Jiménez', stage: 'NEW', source: 'WHATSAPP', destination: 'Cancún', next: null },
    { fullName: 'Héctor Salinas', stage: 'CONTACTED', source: 'FACEBOOK', destination: 'Los Cabos', next: 0 },
    { fullName: 'Gabriela Ruiz', stage: 'QUOTED', source: 'INSTAGRAM', destination: 'Europa', next: 1 },
    { fullName: 'Martín Aguilar', stage: 'TO_BOOK', source: 'REFERRAL', destination: 'Puerto Vallarta', next: -1 },
    { fullName: 'Lucía Romero', stage: 'NEW', source: 'LANDING', destination: 'Oaxaca', next: null },
  ];
  for (const [i, l] of leads.entries()) {
    await db.lead.create({
      data: {
        tenantId,
        fullName: l.fullName,
        phone: `+52 55123457${String(i).padStart(2, '0')}`,
        stage: l.stage,
        source: l.source,
        destination: l.destination,
        adults: 2,
        budget: 25000 + i * 5000,
        nextActionAt: l.next === null ? null : at(l.next),
        nextActionNote: l.next === null ? null : 'Mandar opciones de hotel',
        assignedTo: by,
        createdBy: by,
        createdAt: at(-6 + i),
      },
    });
  }

  // Gastos fijos y algunos egresos del mes
  await db.fixedExpense.createMany({
    data: [
      { tenantId, name: 'Renta de oficina', category: 'RENTA', amount: 12000, frequency: 'MONTHLY', dueDay: 5, nextDueDate: at(5), createdBy: by },
      { tenantId, name: 'Internet', category: 'INTERNET', amount: 650, frequency: 'MONTHLY', dueDay: 15, nextDueDate: at(15), createdBy: by },
      { tenantId, name: 'Publicidad en redes', category: 'OTRO', amount: 3000, frequency: 'MONTHLY', dueDay: 1, nextDueDate: at(20), createdBy: by },
    ],
  });
  await money(bank.id, 'EXPENSE', 12000, 'Renta de oficina', at(-25), { category: 'OFICINA' });
  await money(bank.id, 'EXPENSE', 3000, 'Publicidad en Facebook', at(-12), { category: 'PUBLICIDAD' });
  await money(cash.id, 'EXPENSE', 480, 'Papelería', at(-7), { category: 'PAPELERIA' });

  await seedDemoChat(tenantId, by, saleRefs);

  // Saldos finales de las cuentas
  for (const [id, value] of Object.entries(balance)) {
    await db.bankAccount.update({ where: { id }, data: { currentBalance: Math.round(value * 100) / 100 } });
  }

  return { tenantId };
}

/**
 * Chat del equipo de la demo: grupo "Toda la agencia" y un directo, con ventas
 * vinculadas, respuestas, reacciones, un mensaje reenviado y uno fijado.
 */
async function seedDemoChat(tenantId: string, anaId: string, sales: { id: string; label: string }[]) {
  const team = [];
  for (const m of DEMO_TEAM) {
    team.push(
      await db.user.create({
        data: { email: m.email, name: m.name, tenantId, role: 'USER', password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10) },
      }),
    );
  }
  const [luis, sofia, marco] = team;
  const names: Record<string, string> = { [anaId]: 'Ana (demo)', [luis.id]: luis.name ?? 'Luis', [sofia.id]: sofia.name ?? 'Sofía', [marco.id]: marco.name ?? 'Marco' };
  const ref = (i: number) => (sales[i] ? refToken('sale', sales[i].id, sales[i].label) : '');
  const minutesAgo = (min: number) => new Date(Date.now() - min * 60_000);

  type Msg = { by: string; body: string; min: number; reply?: number; react?: [string, string[]][]; fwd?: boolean; pin?: boolean; mention?: string[] };
  const post = async (conversationId: string, list: Msg[]) => {
    const ids: string[] = [];
    for (const m of list) {
      const created = await db.chatMessage.create({
        data: {
          conversationId,
          authorId: m.by,
          authorName: names[m.by],
          body: m.body,
          path: m.fwd ? CHAT_FORWARDED_PATH : '/dashboard',
          replyToId: m.reply === undefined ? null : ids[m.reply],
          mentions: m.mention ?? [],
          createdAt: minutesAgo(m.min),
          pinnedAt: m.pin ? minutesAgo(m.min - 1) : null,
          pinnedBy: m.pin ? anaId : null,
        },
      });
      ids.push(created.id);
      for (const [emoji, users] of m.react ?? []) {
        await db.chatReaction.createMany({ data: users.map((userId) => ({ messageId: created.id, userId, emoji })) });
      }
    }
    return ids;
  };

  // Toda la agencia
  const group = await db.chatConversation.create({ data: { tenantId, kind: 'TEAM', key: 'team', lastMessageAt: minutesAgo(3) } });
  await post(group.id, [
    { by: anaId, body: '¡Buenos días equipo! ☀️ Hoy cerramos la semana: revisen sus cobros pendientes en "Qué hago hoy".', min: 190, pin: true, react: [['👍', [luis.id, sofia.id, marco.id]]] },
    { by: luis.id, body: `Ya quedó el abono de esta venta 🙌\n${ref(0)}`, min: 150, react: [['🎉', [anaId, sofia.id]], ['❤️', [marco.id]]] },
    { by: sofia.id, body: `¿Alguien sabe si ya confirmaron el hotel de esta reservación?\n${ref(2)}`, min: 120 },
    { by: marco.id, body: 'Sí, ayer llegó la confirmación del proveedor. Ya está cargada en la venta ✅', min: 112, reply: 2, react: [['🙏', [sofia.id]]] },
    { by: anaId, body: 'Les paso lo que mandó el mayorista sobre las tarifas de verano:\nSuben 8% a partir del 1.º del próximo mes. Cotizaciones de esta semana todavía con la tarifa actual.', min: 60, fwd: true, react: [['😮', [luis.id, marco.id]]] },
    { by: luis.id, body: `@${names[sofia.id]} te dejo este cliente para que le des seguimiento, viaja pronto ✈️\n${ref(1)}`, min: 25, mention: [sofia.id] },
    { by: sofia.id, body: '¡Va! Le escribo en un rato 😊', min: 20, reply: 5 },
    { by: marco.id, body: '¿Comemos juntos hoy para revisar metas? 🌮', min: 3, react: [['😂', [luis.id]], ['✅', [anaId, sofia.id]]] },
  ]);
  const all = [anaId, luis.id, sofia.id, marco.id];
  await db.chatMember.createMany({
    data: all.map((userId) => ({ conversationId: group.id, userId, lastReadAt: userId === anaId ? minutesAgo(30) : minutesAgo(userId === marco.id ? 2 : 10) })),
  });

  // Directo con Sofía
  const dm = await db.chatConversation.create({ data: { tenantId, kind: 'DIRECT', key: directKey(anaId, sofia.id), lastMessageAt: minutesAgo(40) } });
  await post(dm.id, [
    { by: sofia.id, body: 'Ana, ¿me ayudas con un descuento para esta cotización? El cliente pide 5% 🙏', min: 55 },
    { by: anaId, body: `Dale 3% y le regalas el traslado al aeropuerto 😉\n${ref(5)}`, min: 50, react: [['❤️', [sofia.id]]] },
    { by: sofia.id, body: '¡Aceptó! Ya lo convierto a venta 🎉', min: 40, reply: 1, react: [['🎉', [anaId]]] },
  ]);
  await db.chatMember.createMany({
    data: [
      { conversationId: dm.id, userId: anaId, lastReadAt: minutesAgo(45) },
      { conversationId: dm.id, userId: sofia.id, lastReadAt: minutesAgo(39) },
    ],
  });
}
