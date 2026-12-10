import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// Descargar los datos de la agencia en CSV (se abre en Excel). Solo quien administra la agencia.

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

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const tenantId = access.tenantId;
    if (!rateLimit(`export:${tenantId}`, 20, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiadas descargas. Intenta en un rato.' }, { status: 429 });
    }
    const tipo = new URL(request.url).searchParams.get('tipo');
    let name: string;
    let csv: string;

    if (tipo === 'clientes') {
      const clients = await prisma.client.findMany({ where: { tenantId }, orderBy: { fullName: 'asc' } });
      name = 'clientes';
      csv = toCsv(
        ['Nombre', 'Teléfono', 'Correo', 'INE', 'Pasaporte', 'CURP', 'Nacimiento', 'Alta'],
        clients.map((c) => [c.fullName, c.phone, c.email, c.ine, c.passport, c.curp, c.birthDate, c.createdAt])
      );
    } else if (tipo === 'ventas') {
      const bookings = await prisma.booking.findMany({
        where: { tenantId },
        orderBy: { saleDate: 'desc' },
        include: { client: { select: { fullName: true } }, destination: { select: { name: true } }, payments: { select: { paidAmount: true } } },
      });
      name = 'ventas-y-cotizaciones';
      csv = toCsv(
        ['Tipo', 'Reservación', 'Cliente', 'Destino', 'Fecha', 'Salida', 'Regreso', 'Adultos', 'Menores', 'Total', 'Costo neto', 'Anticipo', 'Pagado', 'Saldo', 'Estado', 'Notas'],
        bookings.map((b) => {
          // Contado = pagado completo; credito = anticipo + abonos (igual que el resto del sistema)
          const paid = b.paymentType === 'CASH' ? b.totalPrice : (b.downPayment || 0) + b.payments.reduce((s, p) => s + (p.paidAmount || 0), 0);
          return [
            b.type === 'QUOTATION' ? 'Cotización' : 'Venta',
            b.reservationNumber,
            b.client.fullName,
            b.destination?.name,
            b.saleDate,
            b.departureDate,
            b.returnDate,
            b.numAdults,
            b.numChildren,
            b.totalPrice,
            b.netCost,
            b.downPayment,
            b.type === 'QUOTATION' ? null : paid,
            b.type === 'QUOTATION' ? null : Math.max(0, b.totalPrice - paid),
            b.status === 'CANCELLED' ? 'Cancelada' : b.status === 'COMPLETED' ? 'Completada' : 'Activa',
            b.notes,
          ];
        })
      );
    } else if (tipo === 'abonos') {
      const plans = await prisma.paymentPlan.findMany({
        where: { booking: { tenantId, type: 'SALE' } },
        orderBy: [{ dueDate: 'asc' }],
        include: { booking: { select: { reservationNumber: true, saleDate: true, client: { select: { fullName: true } } } } },
      });
      name = 'abonos';
      csv = toCsv(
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
    } else {
      return NextResponse.json({ error: 'Elige qué quieres descargar' }, { status: 400 });
    }

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="travelflow-${name}-${fmtDate(new Date())}.csv"`,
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
