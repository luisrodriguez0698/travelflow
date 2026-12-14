import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { fmtDateTime } from '@/components/admin/ui';

export const dynamic = 'force-dynamic';

const ACTIONS: Record<string, string> = {
  'plan.create': 'Creó un plan',
  'offer.create': 'Creó un enlace con descuento',
  'offer.disable': 'Desactivó un enlace',
  'offer.enable': 'Reactivó un enlace',
  'offer.delete': 'Eliminó un enlace',
  'tenant.delete': 'Eliminó una agencia',
  'tenant.exclusive-invitation': 'Cambió la invitación pase de abordar',
  'tenant.view-as': 'Entró a ver una agencia (solo lectura)',
  'tenant.auto-delete': 'Se borró una agencia cancelada (90 días)',
  'plan.update': 'Editó un plan',
  'plan.delete': 'Eliminó un plan',
  'tenant.update': 'Editó la suscripción',
  'tenant.pause': 'Pausó la cuenta',
  'tenant.extras': 'Cambió las funciones extra',
  'tenant.discount': 'Cambió el descuento',
  'invoice.attach': 'Adjuntó una factura',
  'invoice.remove': 'Quitó una factura',
  'legal.update': 'Editó términos o privacidad',
  'tenant.resume': 'Reactivó la cuenta',
  'tenant.cancel': 'Canceló la suscripción',
  'tenant.extend_trial': 'Extendió la prueba',
  'payment.create': 'Registró un pago',
  'payment.delete': 'Borró un pago',
  'settings.update': 'Cambió los ajustes',
};

export default async function AdminLogPage() {
  await platformAdminOr404();
  const logs = await prisma.platformAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  const tenantIds = [...new Set(logs.map((l) => l.tenantId).filter((id): id is string => Boolean(id)))];
  const tenants = new Map((await prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Bitácora</h1>
        <p className="text-sm text-muted-foreground">Todo lo que se hizo desde este panel (últimos 200).</p>
      </div>
      {/* Celular: lista compacta (sin deslizar de lado) */}
      <ul className="divide-y rounded-xl border bg-card shadow-sm md:hidden">
        {logs.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted-foreground">Sin movimientos todavía.</li>}
        {logs.map((l) => {
          const details = (l.details ?? {}) as Record<string, unknown>;
          return (
            <li key={l.id} className="space-y-0.5 px-4 py-3 text-sm">
              <p className="font-medium">{ACTIONS[l.action] ?? l.action}</p>
              <p className="break-words">
                {l.tenantId ? (
                  <Link href={`/admin/agencias/${l.tenantId}`} className="text-primary hover:underline">
                    {tenants.get(l.tenantId) ?? 'Agencia eliminada'}
                  </Link>
                ) : typeof details.name === 'string' ? (
                  details.name
                ) : null}
              </p>
              <p className="break-all text-xs text-muted-foreground">
                {fmtDateTime(l.createdAt)} · {l.actorEmail}
              </p>
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto rounded-xl border bg-card shadow-sm md:block">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Cuándo</th>
              <th className="px-3 py-3 font-medium">Qué</th>
              <th className="px-3 py-3 font-medium">Agencia / detalle</th>
              <th className="px-3 py-3 font-medium">Quién</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {logs.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">
                  Sin movimientos todavía.
                </td>
              </tr>
            )}
            {logs.map((l) => {
              const details = (l.details ?? {}) as Record<string, unknown>;
              return (
                <tr key={l.id}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">{fmtDateTime(l.createdAt)}</td>
                  <td className="px-3 py-2.5">{ACTIONS[l.action] ?? l.action}</td>
                  <td className="px-3 py-2.5">
                    {l.tenantId ? (
                      <Link href={`/admin/agencias/${l.tenantId}`} className="hover:text-primary hover:underline">
                        {tenants.get(l.tenantId) ?? 'Agencia eliminada'}
                      </Link>
                    ) : typeof details.name === 'string' ? (
                      details.name
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{l.actorEmail}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
