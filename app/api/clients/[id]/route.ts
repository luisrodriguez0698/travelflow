import { NextRequest, NextResponse } from 'next/server';
import { phoneError } from '@/lib/phone';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess(['clientes', 'ventas', 'cotizaciones']);
    const tenantId = access.tenantId;
    const clientId = params?.id;

    const client = await prisma.client.findFirst({
      where: {
        id: clientId,
        ...access.clientScope,
      },
    });

    if (!client) {
      return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });
    }

    return NextResponse.json(client);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching client:', error);
    return NextResponse.json({ error: 'Error al cargar cliente' }, { status: 500 });
  }
}

async function updateClient(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const access = await requireAccess(['clientes', 'ventas', 'cotizaciones'], 'edit');
    const tenantId = access.tenantId;
    const clientId = params?.id;
    const body = await request.json();

    const { fullName, ine, passport, passportExpiresAt, curp, phone, email, birthDate } = body;

    if (!fullName) {
      return NextResponse.json(
        { error: 'El nombre es requerido' },
        { status: 400 }
      );
    }

    // Telefono con clave de pais ("+52 9611234567"): debe tener los digitos del pais
    const phoneIssue = phoneError(phone);
    if (phoneIssue) {
      return NextResponse.json({ error: `Teléfono: ${phoneIssue}` }, { status: 400 });
    }

    // Vigencia del pasaporte (opcional): fecha valida o nada
    const passportExpiry = passportExpiresAt ? new Date(passportExpiresAt) : null;
    if (passportExpiry && Number.isNaN(passportExpiry.getTime())) {
      return NextResponse.json({ error: 'La vigencia del pasaporte no es una fecha válida' }, { status: 400 });
    }

    const client = await prisma.client.updateMany({
      where: {
        id: clientId,
        ...access.clientScope,
      },
      data: {
        fullName,
        ine: ine || null,
        passport: passport || null,
        passportExpiresAt: passportExpiry,
        curp: curp || null,
        phone: phone || null,
        email: email || null,
        birthDate: birthDate ? new Date(birthDate) : null,
        ...(typeof body.whatsappOptIn === 'boolean' ? { whatsappOptIn: body.whatsappOptIn } : {}),
      },
    });

    if (client.count === 0) {
      return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });
    }


    return NextResponse.json({ message: 'Cliente actualizado' });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error updating client:', error);
    return NextResponse.json({ error: 'Error al actualizar cliente' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return updateClient(request, { params: await context.params });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return updateClient(request, { params: await context.params });
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('clientes', 'delete');
    const tenantId = access.tenantId;
    const clientId = params?.id;

    // Check if client has bookings
    const bookings = await prisma.booking.findFirst({
      where: {
        clientId,
        tenantId,
      },
    });

    if (bookings) {
      return NextResponse.json(
        { error: 'No se puede eliminar un cliente con ventas registradas' },
        { status: 400 }
      );
    }

    const result = await prisma.client.deleteMany({
      where: {
        id: clientId,
        ...access.clientScope,
      },
    });

    if (result.count === 0) {
      return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });
    }


    return NextResponse.json({ message: 'Cliente eliminado' });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error deleting client:', error);
    return NextResponse.json({ error: 'Error al eliminar cliente' }, { status: 500 });
  }
}
