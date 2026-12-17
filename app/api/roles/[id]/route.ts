import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { deniedText } from '@/lib/access-denied';
import { isProtectedRole, sanitizeRolePermissions } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const tenantId = await requirePermission('usuarios', 'edit');
    const { id } = await params;
    const body = await request.json();
    const { name } = body;
    const ownDataOnly = body.ownDataOnly === true;
    // Formato nuevo; cualquier accion implica "ver"
    const permissions = sanitizeRolePermissions(body.permissions);

    if (!name || permissions.length === 0) {
      return NextResponse.json(
        { error: 'Nombre y al menos un permiso requeridos' },
        { status: 400 }
      );
    }

    const role = await prisma.role.findFirst({
      where: { id, tenantId },
    });

    if (!role) {
      return NextResponse.json({ error: 'Rol no encontrado' }, { status: 404 });
    }

    if (isProtectedRole(role)) {
      return NextResponse.json(
        { error: 'El rol Admin no se puede modificar' },
        { status: 400 }
      );
    }

    // Check name uniqueness (exclude self)
    const duplicate = await prisma.role.findFirst({
      where: { tenantId, name, NOT: { id } },
    });

    if (duplicate) {
      return NextResponse.json(
        { error: 'Ya existe un rol con ese nombre' },
        { status: 400 }
      );
    }

    const updated = await prisma.role.update({
      where: { id },
      data: { name, permissions, ownDataOnly },
      include: { _count: { select: { users: { where: { deletedAt: null } }, invitations: true } } },
    });

    // Update the role name string on all users with this role
    await prisma.user.updateMany({
      where: { roleId: id },
      data: { role: name },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    if (error.message === 'Forbidden') {
      return NextResponse.json({ error: deniedText(error) }, { status: 403 });
    }
    console.error('Error updating role:', error);
    return NextResponse.json({ error: 'Error al actualizar rol' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const tenantId = await requirePermission('usuarios', 'delete');
    const { id } = await params;

    const role = await prisma.role.findFirst({
      where: { id, tenantId },
      include: { _count: { select: { users: { where: { deletedAt: null } } } } },
    });

    if (!role) {
      return NextResponse.json({ error: 'Rol no encontrado' }, { status: 404 });
    }

    if (isProtectedRole(role)) {
      return NextResponse.json(
        { error: 'El rol Admin no se puede eliminar' },
        { status: 400 }
      );
    }

    if (role._count.users > 0) {
      return NextResponse.json(
        { error: `No se puede eliminar: ${role._count.users} usuario(s) tienen este rol asignado` },
        { status: 400 }
      );
    }

    await prisma.role.delete({ where: { id } });

    return NextResponse.json({ success: true, message: 'Rol eliminado' });
  } catch (error: any) {
    if (error.message === 'Forbidden') {
      return NextResponse.json({ error: deniedText(error) }, { status: 403 });
    }
    console.error('Error deleting role:', error);
    return NextResponse.json({ error: 'Error al eliminar rol' }, { status: 500 });
  }
}
