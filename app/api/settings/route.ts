import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { dayInput } from '@/lib/agenda';

export const dynamic = 'force-dynamic';

// Obtener configuración de la agencia
export async function GET() {
  try {
    const tenantId = await requirePermission('configuracion');

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        logo: true,
        email: true,
        phone: true,
        address: true,
        policies: true,
        anniversaryDate: true,
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    }

    return NextResponse.json(tenant);
  } catch (error) {
    console.error('Error fetching settings:', error);
    return NextResponse.json(
      { error: 'Error al obtener configuración' },
      { status: 500 }
    );
  }
}

const MAX = { name: 120, email: 160, phone: 40, address: 500, policies: 10000, logo: 1000 } as const;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// El logo solo puede ser una URL https/http o una ruta de archivo propia (nunca javascript:, data:, etc.)
const validLogo = (v: string) => /^https?:\/\/[^\s"'<>]+$/i.test(v) || /^[\w\-./]+$/.test(v);

// Actualizar configuración de la agencia. Solo cambia los campos que se envían,
// así el logo se guarda al instante sin tocar lo que se esté editando en el formulario.
export async function PUT(request: NextRequest) {
  try {
    const tenantId = await requirePermission('configuracion', 'edit');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    }

    const data: {
      name?: string;
      logo?: string | null;
      email?: string;
      phone?: string;
      address?: string | null;
      policies?: string | null;
      anniversaryDate?: Date | null;
    } = {};

    if ('name' in body) {
      const name = text(body.name, MAX.name);
      if (!name) {
        return NextResponse.json({ error: 'El nombre de la agencia es obligatorio' }, { status: 400 });
      }
      data.name = name;
    }
    if ('logo' in body) {
      const logo = text(body.logo, MAX.logo);
      if (logo && !validLogo(logo)) {
        return NextResponse.json({ error: 'El logo no es válido' }, { status: 400 });
      }
      data.logo = logo || null;
    }
    if ('email' in body) data.email = text(body.email, MAX.email);
    if ('phone' in body) data.phone = text(body.phone, MAX.phone);
    if ('address' in body) data.address = text(body.address, MAX.address) || null;
    if ('policies' in body) data.policies = text(body.policies, MAX.policies) || null;
    // Aniversario de la agencia (sale en la Agenda)
    if ('anniversaryDate' in body) {
      data.anniversaryDate = typeof body.anniversaryDate === 'string' ? dayInput(body.anniversaryDate) : null;
    }

    const tenant = await prisma.tenant.update({
      where: { id: tenantId },
      data,
      select: {
        id: true,
        name: true,
        logo: true,
        email: true,
        phone: true,
        address: true,
        policies: true,
        anniversaryDate: true,
      },
    });

    return NextResponse.json(tenant);
  } catch (error) {
    console.error('Error updating settings:', error);
    return NextResponse.json(
      { error: 'Error al actualizar configuración' },
      { status: 500 }
    );
  }
}
