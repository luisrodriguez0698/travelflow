import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, getSessionUser, getTenantOwnerId } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { deniedText } from '@/lib/access-denied';

export const dynamic = 'force-dynamic';

const updateUserSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es requerido').max(120).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  roleId: z.string().min(1, 'Rol requerido').optional(),
  isActive: z.boolean().optional(),
  // Para la agenda: cumpleaños y aniversario laboral (YYYY-MM-DD) y puesto
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').nullable().optional(),
  hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').nullable().optional(),
  jobTitle: z.string().trim().max(80).nullable().optional(),
});

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const tenantId = await requirePermission('usuarios', 'edit');
    const sessionUser = await getSessionUser();
    const { id } = await params;

    const parsed = updateUserSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    }
    const { name, phone, roleId, isActive, birthDate, hireDate, jobTitle } = parsed.data;

    // Verify user belongs to tenant
    const user = await prisma.user.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: { roleRef: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const roleChanged = roleId !== undefined && roleId !== user.roleId;
    const activeChanged = isActive !== undefined && isActive !== user.isActive;

    if (roleChanged || activeChanged) {
      if (sessionUser && id === sessionUser.id) {
        return NextResponse.json(
          { error: 'No puedes cambiar tu propio rol ni desactivarte' },
          { status: 400 }
        );
      }
      if (id === (await getTenantOwnerId(tenantId))) {
        return NextResponse.json(
          { error: 'El propietario de la agencia no puede cambiar de rol ni desactivarse' },
          { status: 400 }
        );
      }
    }

    const data: {
      name?: string;
      phone?: string | null;
      roleId?: string;
      role?: string;
      isActive?: boolean;
      birthDate?: Date | null;
      hireDate?: Date | null;
      jobTitle?: string | null;
    } = {};

    if (name !== undefined && name !== user.name) {
      data.name = name;
    }

    if (phone !== undefined && (phone || null) !== user.phone) {
      data.phone = phone || null;
    }

    if (roleChanged) {
      // Verify role belongs to tenant
      const role = await prisma.role.findFirst({
        where: { id: roleId, tenantId },
      });

      if (!role) {
        return NextResponse.json({ error: 'Rol no válido' }, { status: 400 });
      }

      data.roleId = role.id;
      data.role = role.name;
    }

    // Fechas a mediodia UTC para que no se recorran de dia por zona horaria
    if (birthDate !== undefined) data.birthDate = birthDate ? new Date(`${birthDate}T12:00:00Z`) : null;
    if (hireDate !== undefined) data.hireDate = hireDate ? new Date(`${hireDate}T12:00:00Z`) : null;
    if (jobTitle !== undefined) data.jobTitle = jobTitle || null;

    if (activeChanged) {
      data.isActive = isActive;
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
      include: { roleRef: { select: { id: true, name: true } } },
    });

    return NextResponse.json({
      id: updated.id,
      email: updated.email,
      name: updated.name,
      phone: updated.phone,
      role: updated.role,
      roleId: updated.roleId,
      isActive: updated.isActive,
      roleRef: updated.roleRef,
      birthDate: updated.birthDate,
      hireDate: updated.hireDate,
      jobTitle: updated.jobTitle,
    });
  } catch (error: any) {
    if (error.message === 'Forbidden') {
      return NextResponse.json({ error: deniedText(error) }, { status: 403 });
    }
    console.error('Error updating user:', error);
    return NextResponse.json({ error: 'Error al actualizar usuario' }, { status: 500 });
  }
}
