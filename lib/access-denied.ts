import { ACTION_LABELS, ASSIGN_LABEL, MODULE_LABELS, PAYMENTS_LABEL, type ModulePermission, type PermissionAction } from './permissions';

/**
 * "Forbidden" con el detalle de que permiso falto, para explicarle a la persona
 * que le falta y a quien pedirselo. El message sigue siendo 'Forbidden' para
 * las rutas que comparan error.message.
 */
export class AccessDeniedError extends Error {
  constructor(
    public modules: string[],
    public action: PermissionAction
  ) {
    super('Forbidden');
  }
}

/** "No tienes permiso para registrar pagos a proveedores (Proveedores)." */
export function deniedMessage(modules: string[], action: PermissionAction): string {
  const m = modules[0] as ModulePermission;
  const area = MODULE_LABELS[m] ?? m;
  const what =
    action === 'view'
      ? `ver ${area}`
      : action === 'payments' && PAYMENTS_LABEL[m]
        ? `${PAYMENTS_LABEL[m]!.charAt(0).toLowerCase()}${PAYMENTS_LABEL[m]!.slice(1)} (${area})`
        : action === 'assign' && ASSIGN_LABEL[m]
          ? `${ASSIGN_LABEL[m]!.charAt(0).toLowerCase()}${ASSIGN_LABEL[m]!.slice(1)} (${area})`
          : `${ACTION_LABELS[action].toLowerCase()} en ${area}`;
  return `No tienes permiso para ${what}. Pídeselo a quien administra tu agencia (Equipo › Roles).`;
}

/** Texto para un 403: detallado si sabemos que permiso falto. */
export function deniedText(error: unknown): string {
  if (error instanceof AccessDeniedError) return deniedMessage(error.modules, error.action);
  return 'No tienes permiso para hacer esto. Pídeselo a quien administra tu agencia (Equipo › Roles).';
}
