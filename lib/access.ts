import { NextResponse } from 'next/server';
import { getSessionUser } from './get-tenant';
import { can, type PermissionAction } from './permissions';
import { AccessDeniedError, deniedMessage } from './access-denied';

export { AccessDeniedError, deniedMessage };

// Control de acceso de las APIs:
// 1. Permiso de modulo: el rol debe tener al menos uno de los modulos indicados.
// 2. Alcance de datos: si el rol tiene "ownDataOnly", el usuario solo ve las
//    ventas/cotizaciones que creo y los clientes que creo o a los que les vendio.

export interface Access {
  tenantId: string;
  userId: string;
  ownOnly: boolean;
  /** Filtro para prisma.booking (ventas y cotizaciones). */
  bookingScope: { tenantId: string; createdBy?: string };
  /** Filtro para prisma.client. */
  clientScope: { tenantId: string; AND?: object[] };
  /** Cuentas bancarias que puede ver y usar (las suyas + las compartidas). */
  bankScope: { tenantId: string; AND?: object[] };
  /** Cuentas bancarias que puede administrar (editar, archivar): solo las suyas. */
  bankOwnScope: { tenantId: string; createdBy?: string };
  /** ¿Tiene esta accion en el modulo? */
  can: (module: string, action?: PermissionAction) => boolean;
}

function buildAccess(user: { id: string; tenantId: string; ownDataOnly: boolean; role: string; permissions: string[] }): Access {
  const ownOnly = user.ownDataOnly;
  return {
    tenantId: user.tenantId,
    userId: user.id,
    ownOnly,
    bookingScope: ownOnly ? { tenantId: user.tenantId, createdBy: user.id } : { tenantId: user.tenantId },
    clientScope: ownOnly
      ? {
          tenantId: user.tenantId,
          // AND para no chocar con un OR de busqueda en el mismo where
          AND: [{ OR: [{ createdBy: user.id }, { bookings: { some: { createdBy: user.id } } }] }],
        }
      : { tenantId: user.tenantId },
    bankScope: ownOnly
      ? { tenantId: user.tenantId, AND: [{ OR: [{ createdBy: user.id }, { shared: true }] }] }
      : { tenantId: user.tenantId },
    bankOwnScope: ownOnly ? { tenantId: user.tenantId, createdBy: user.id } : { tenantId: user.tenantId },
    can: (module, action = 'view') => allows(user, [module], action),
  };
}

function allows(user: { role: string; permissions: string[] }, modules: string[], action: PermissionAction) {
  // Legacy ADMIN sin arreglo de permisos: acceso total
  if (user.role === 'ADMIN' && user.permissions.length === 0) return true;
  return modules.some((m) => can(user.permissions, m, action));
}

/**
 * Exige sesion y la accion en al menos uno de los modulos
 * (p. ej. requireAccess('ventas', 'edit')). Lanza 'Unauthorized' / 'Forbidden'.
 */
export async function requireAccess(modules: string | string[], action: PermissionAction = 'view'): Promise<Access> {
  const user = await getSessionUser();
  if (!user) throw new Error('Unauthorized');
  const list = Array.isArray(modules) ? modules : [modules];
  if (!allows(user, list, action)) throw new AccessDeniedError(list, action);
  return buildAccess(user);
}

/** Como requireAccess pero devuelve null en vez de lanzar (para paneles opcionales). */
export async function getAccess(modules: string | string[]): Promise<Access | null> {
  const user = await getSessionUser();
  if (!user || !allows(user, Array.isArray(modules) ? modules : [modules], 'view')) return null;
  return buildAccess(user);
}

/** Convierte los errores de acceso en 401/403; null si es otro error. */
export function accessErrorResponse(error: unknown): NextResponse | null {
  const message = (error as { message?: string } | null)?.message;
  if (message === 'Unauthorized') return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
  if (error instanceof AccessDeniedError) return NextResponse.json({ error: deniedMessage(error.modules, error.action) }, { status: 403 });
  if (message === 'Forbidden') return NextResponse.json({ error: 'No tienes permiso para hacer esto. Pídeselo a quien administra tu agencia (Equipo › Roles).' }, { status: 403 });
  return null;
}
