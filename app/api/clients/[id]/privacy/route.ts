import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma, prismaBase } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

// Derechos ARCO (Ley Federal de Proteccion de Datos Personales): el cliente
// puede pedir una copia de sus datos o que se borren. Las ventas y pagos se
// conservan (obligaciones fiscales), pero sin datos que lo identifiquen.

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Copia de los datos personales del cliente (JSON para entregarle). */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('clientes');
    const client = await prisma.client.findFirst({
      where: { id: params.id, ...access.clientScope },
      select: {
        id: true,
        fullName: true,
        ine: true,
        passport: true,
        passportExpiresAt: true,
        curp: true,
        phone: true,
        email: true,
        birthDate: true,
        createdAt: true,
        bookings: {
          where: { tenantId: access.tenantId },
          select: {
            type: true,
            status: true,
            saleDate: true,
            departureDate: true,
            returnDate: true,
            totalPrice: true,
            destination: { select: { name: true } },
            passengers: { select: { name: true, type: true, age: true } },
            payments: { select: { paymentNumber: true, dueDate: true, amount: true, paidAmount: true, paidDate: true } },
          },
          orderBy: { saleDate: 'desc' },
        },
        leads: { select: { fullName: true, phone: true, email: true, destination: true, createdAt: true } },
        raffleParticipants: { select: { name: true, phone: true, createdAt: true, raffle: { select: { name: true } } } },
      },
    });
    if (!client) return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });

    const [tenant, user] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } }),
      getSessionUser(),
    ]);
    if (user) {
      await logAudit({
        tenantId: access.tenantId,
        userId: user.id,
        userName: user.name,
        action: 'EXPORT',
        entity: 'clients',
        entityId: client.id,
        changes: { arco: 'acceso' },
      });
    }

    const payload = {
      generado: new Date().toISOString(),
      responsable: tenant?.name ?? '',
      titular: {
        nombre: client.fullName,
        telefono: client.phone,
        correo: client.email,
        fechaNacimiento: client.birthDate,
        ine: client.ine,
        curp: client.curp,
        pasaporte: client.passport,
        vigenciaPasaporte: client.passportExpiresAt,
        registradoEl: client.createdAt,
      },
      viajesYCotizaciones: client.bookings.map((b) => ({
        tipo: b.type === 'QUOTATION' ? 'Cotización' : 'Venta',
        estado: b.status,
        fecha: b.saleDate,
        destino: b.destination?.name ?? null,
        salida: b.departureDate,
        regreso: b.returnDate,
        total: b.totalPrice,
        pasajeros: b.passengers,
        pagos: b.payments,
      })),
      prospectos: client.leads,
      rifas: client.raffleParticipants.map((r) => ({ rifa: r.raffle?.name ?? null, nombre: r.name, telefono: r.phone, fecha: r.createdAt })),
    };
    const fileName = `datos-${norm(client.fullName).replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'cliente'}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error exporting client data:', error);
    return NextResponse.json({ error: 'No se pudieron exportar los datos' }, { status: 500 });
  }
}

const schema = z.object({ confirmName: z.string().min(1).max(200) });

/** Borra los datos personales (cancelacion ARCO). Las ventas quedan, sin nombre ni contacto. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('clientes', 'delete');
    const tenantId = access.tenantId;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe el nombre del cliente para confirmar' }, { status: 400 });

    const client = await prisma.client.findFirst({ where: { id: params.id, ...access.clientScope }, select: { id: true, fullName: true } });
    if (!client) return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });
    if (norm(parsed.data.confirmName) !== norm(client.fullName)) {
      return NextResponse.json({ error: 'El nombre no coincide' }, { status: 400 });
    }

    const label = `Cliente eliminado #${client.id.slice(-6).toUpperCase()}`;
    // prismaBase: sin bitacora automatica (guardaria los datos que estamos borrando)
    await prismaBase.$transaction([
      prismaBase.client.update({
        where: { id: client.id },
        data: { fullName: label, ine: null, passport: null, passportExpiresAt: null, curp: null, phone: null, email: null, birthDate: null },
      }),
      prismaBase.lead.updateMany({
        where: { tenantId, clientId: client.id },
        data: { fullName: label, phone: null, email: null, notes: null, nextActionNote: null, lostNote: null },
      }),
      prismaBase.raffleParticipant.updateMany({ where: { tenantId, clientId: client.id }, data: { name: label, phone: null } }),
      prismaBase.bookingPassenger.updateMany({ where: { isHolder: true, booking: { tenantId, clientId: client.id } }, data: { name: label, age: null } }),
      prismaBase.bookingItemPassenger.updateMany({
        where: { isHolder: true, bookingItem: { booking: { tenantId, clientId: client.id } } },
        data: { name: label, age: null },
      }),
      // Links al cliente: ya no tiene sentido que sigan abiertos
      prismaBase.booking.updateMany({ where: { tenantId, clientId: client.id }, data: { shareEnabled: false } }),
      // La bitacora guardaba los valores anteriores: se borran tambien
      prismaBase.auditLog.updateMany({ where: { tenantId, entity: 'clients', entityId: client.id }, data: { changes: { borrado: 'Datos eliminados a petición del titular (ARCO)' } } }),
    ]);

    const user = await getSessionUser();
    if (user) {
      await logAudit({
        tenantId,
        userId: user.id,
        userName: user.name,
        action: 'UPDATE',
        entity: 'clients',
        entityId: client.id,
        changes: { arco: 'cancelación', resultado: 'Datos personales eliminados; ventas y pagos conservados sin datos de contacto' },
      });
    }
    return NextResponse.json({ ok: true, name: label });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error anonymizing client:', error);
    return NextResponse.json({ error: 'No se pudieron borrar los datos' }, { status: 500 });
  }
}
