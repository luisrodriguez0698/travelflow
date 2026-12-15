import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { tenantHasPlanItem } from '@/lib/tenant-plan';
import { BACKUP_PLAN_ITEM } from '@/lib/plans';
import { strToU8, zipSync } from 'fflate';

export const dynamic = 'force-dynamic';

// Descargar los datos de la agencia en CSV (se abre en Excel), uno por uno o todos juntos
// en un ZIP (respaldo). Solo quien administra la agencia.

type Row = (string | number | Date | null | undefined)[];

const fmtDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');

/** Celda segura: comillas escapadas y sin formulas (=, +, -, @ al inicio). */
function cell(v: string | number | Date | null | undefined): string {
  if (v == null) return '';
  if (v instanceof Date) return fmtDate(v);
  if (typeof v === 'number') return String(Math.round(v * 100) / 100);
  let s = v.replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const toCsv = (header: string[], rows: Row[]) => '\uFEFF' + [header.map(cell), ...rows.map((r) => r.map(cell))].map((r) => r.join(',')).join('\r\n');

const STATUS = (s: string) => (s === 'CANCELLED' ? 'Cancelado' : s === 'COMPLETED' ? 'Completada' : 'Activo');

/** Cada archivo del respaldo: nombre -> CSV. */
const BUILDERS: Record<string, (tenantId: string) => Promise<string>> = {
  clientes: async (tenantId) => {
    const clients = await prisma.client.findMany({ where: { tenantId }, orderBy: { fullName: 'asc' } });
    return toCsv(
      ['Nombre', 'Teléfono', 'Correo', 'INE', 'Pasaporte', 'Vigencia pasaporte', 'CURP', 'Nacimiento', 'Alta'],
      clients.map((c) => [c.fullName, c.phone, c.email, c.ine, c.passport, c.passportExpiresAt, c.curp, c.birthDate, c.createdAt])
    );
  },
  'ventas-y-cotizaciones': async (tenantId) => {
    const bookings = await prisma.booking.findMany({
      where: { tenantId },
      orderBy: { saleDate: 'desc' },
      include: { client: { select: { fullName: true } }, destination: { select: { name: true } }, supplier: { select: { name: true } }, payments: { select: { paidAmount: true } } },
    });
    return toCsv(
      ['Tipo', 'Reservación', 'Cliente', 'Destino', 'Proveedor', 'Fecha', 'Salida', 'Regreso', 'Adultos', 'Menores', 'Total', 'Costo neto', 'Anticipo', 'Pagado', 'Saldo', 'Estado', 'Notas'],
      bookings.map((b) => {
        // Contado = pagado completo; credito = anticipo + abonos (igual que el resto del sistema)
        const paid = b.paymentType === 'CASH' ? b.totalPrice : (b.downPayment || 0) + b.payments.reduce((s, p) => s + (p.paidAmount || 0), 0);
        const quote = b.type === 'QUOTATION';
        return [
          quote ? 'Cotización' : 'Venta',
          b.reservationNumber,
          b.client.fullName,
          b.destination?.name,
          b.supplier?.name,
          b.saleDate,
          b.departureDate,
          b.returnDate,
          b.numAdults,
          b.numChildren,
          b.totalPrice,
          b.netCost,
          b.downPayment,
          quote ? null : paid,
          quote ? null : Math.max(0, b.totalPrice - paid),
          b.status === 'CANCELLED' ? 'Cancelada' : b.status === 'COMPLETED' ? 'Completada' : 'Activa',
          b.notes,
        ];
      })
    );
  },
  abonos: async (tenantId) => {
    const plans = await prisma.paymentPlan.findMany({
      where: { booking: { tenantId, type: 'SALE' } },
      orderBy: [{ dueDate: 'asc' }],
      include: { booking: { select: { reservationNumber: true, saleDate: true, client: { select: { fullName: true } } } } },
    });
    return toCsv(
      ['Cliente', 'Reservación', 'Fecha de venta', 'Abono #', 'Vence', 'Monto', 'Pagado', 'Fecha de pago', 'Estado'],
      plans.map((p) => [
        p.booking.client.fullName,
        p.booking.reservationNumber,
        p.booking.saleDate,
        p.paymentNumber,
        p.dueDate,
        p.amount,
        p.paidAmount,
        p.paidDate,
        p.status === 'PAID' ? 'Pagado' : p.status === 'OVERDUE' ? 'Vencido' : 'Pendiente',
      ])
    );
  },
  proveedores: async (tenantId) => {
    const suppliers = await prisma.supplier.findMany({ where: { tenantId }, orderBy: { name: 'asc' } });
    return toCsv(
      ['Nombre', 'Teléfono', 'Correo', 'Tipo', 'Alta'],
      suppliers.map((s) => [s.name, s.phone, s.email, s.serviceType, s.createdAt])
    );
  },
  'pagos-a-proveedores': async (tenantId) => {
    const pays = await prisma.supplierPayment.findMany({
      where: { tenantId },
      orderBy: { date: 'desc' },
      include: { supplier: { select: { name: true } }, booking: { select: { reservationNumber: true, client: { select: { fullName: true } } } }, bankAccount: { select: { referenceName: true } } },
    });
    return toCsv(
      ['Fecha', 'Proveedor', 'Reservación', 'Cliente', 'Cuenta', 'Monto (MXN)', 'Moneda', 'Monto en moneda', 'Tipo de cambio', 'Estado', 'Notas'],
      pays.map((p) => [p.date, p.supplier.name, p.booking.reservationNumber, p.booking.client.fullName, p.bankAccount.referenceName, p.amount, p.fxCurrency, p.fxAmount, p.fxRate, STATUS(p.status), p.notes])
    );
  },
  'movimientos-bancarios': async (tenantId) => {
    const txs = await prisma.bankTransaction.findMany({
      where: { tenantId },
      orderBy: { date: 'desc' },
      include: { bankAccount: { select: { referenceName: true, bankName: true } } },
    });
    const TYPES: Record<string, string> = { INCOME: 'Ingreso', EXPENSE: 'Egreso', TRANSFER: 'Transferencia' };
    return toCsv(
      ['Fecha', 'Cuenta', 'Banco', 'Tipo', 'Monto', 'Descripción', 'Referencia', 'Categoría', 'Forma de pago', 'Estado'],
      txs.map((t) => [t.date, t.bankAccount.referenceName, t.bankAccount.bankName, TYPES[t.type] ?? t.type, t.amount, t.description, t.reference, t.category, t.paymentMethod, STATUS(t.status)])
    );
  },
  prospectos: async (tenantId) => {
    const leads = await prisma.lead.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    return toCsv(
      ['Nombre', 'Teléfono', 'Correo', 'Origen', 'Etapa', 'Destino', 'Viaja desde', 'Viaja hasta', 'Adultos', 'Menores', 'Presupuesto', 'Siguiente paso', 'Nota', 'Alta'],
      leads.map((l) => [l.fullName, l.phone, l.email, l.source, l.stage, l.destination, l.travelFrom, l.travelTo, l.adults, l.children, l.budget, l.nextActionAt, l.notes, l.createdAt])
    );
  },
  'gastos-fijos': async (tenantId) => {
    const items = await prisma.fixedExpense.findMany({ where: { tenantId }, orderBy: { name: 'asc' } });
    return toCsv(
      ['Nombre', 'Categoría', 'Monto', 'Frecuencia', 'Próximo vencimiento', 'Activo', 'Notas'],
      items.map((f) => [f.name, f.category, f.amount, f.frequency, f.nextDueDate, f.isActive ? 'Sí' : 'No', f.notes])
    );
  },
};

// Nombres anteriores que usa la pantalla de Configuracion
const ALIASES: Record<string, string> = { ventas: 'ventas-y-cotizaciones' };

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const tenantId = access.tenantId;
    if (!rateLimit(`export:${tenantId}`, 20, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiadas descargas. Intenta en un rato.' }, { status: 429 });
    }
    const raw = new URL(request.url).searchParams.get('tipo') ?? '';
    const today = fmtDate(new Date());

    if (raw === 'respaldo') {
      if (!(await tenantHasPlanItem(tenantId, BACKUP_PLAN_ITEM))) {
        return NextResponse.json({ error: 'El respaldo completo no viene en tu plan. Puedes bajar cada parte por separado o mejorar tu plan.' }, { status: 403 });
      }
      const files: Record<string, Uint8Array> = {};
      for (const [name, build] of Object.entries(BUILDERS)) {
        files[`${name}.csv`] = strToU8(await build(tenantId));
      }
      const zip = zipSync(files, { level: 6 });
      return new NextResponse(Buffer.from(zip), {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="niix-respaldo-${today}.zip"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const tipo = ALIASES[raw] ?? raw;
    const build = Object.prototype.hasOwnProperty.call(BUILDERS, tipo) ? BUILDERS[tipo] : null;
    if (!build) return NextResponse.json({ error: 'Elige qué quieres descargar' }, { status: 400 });
    const csv = await build(tenantId);

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="niix-${tipo}-${today}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    console.error('Export error:', error);
    return NextResponse.json({ error: 'No se pudo generar el archivo' }, { status: 500 });
  }
}
