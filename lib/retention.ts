import { prisma, prismaBase } from './prisma';
import { claim, notifyTenantAdmins, notifyPlatformAdmins } from './billing-notify';
import { isPlatformAdminEmail } from './platform-core';
import { deleteTenantFiles } from './storage-usage';

// Agencias canceladas: sus datos se guardan 90 dias para que puedan volver o
// descargar su respaldo. Avisos: al cancelarse y una semana antes de borrar.
// Seguro: nunca se borra sin que el primer aviso tenga al menos 30 dias y el
// ultimo al menos 7 (asi las canceladas antes de este cambio tambien reciben aviso).

const DAY = 86_400_000;
export const RETENTION_DAYS = 90;
const MIN_NOTICE_DAYS = 30;
const FINAL_NOTICE_DAYS = 7;

const keyDay = (d: Date) => d.toISOString().slice(0, 10);
const noticeKey = (canceledAt: Date) => `retention-notice:${keyDay(canceledAt)}`;
const finalKey = (canceledAt: Date) => `retention-final:${keyDay(canceledAt)}`;
const fmtDay = (d: Date) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' }).format(d);

async function sentAt(tenantId: string, key: string): Promise<Date | null> {
  const r = await prisma.subscriptionReminder.findUnique({ where: { tenantId_key: { tenantId, key } }, select: { sentAt: true } });
  return r?.sentAt ?? null;
}

/** Fecha en que se borraran los datos de una agencia cancelada. */
export async function scheduledDeletion(tenantId: string, canceledAt: Date, now = new Date()): Promise<Date> {
  const notice = await sentAt(tenantId, noticeKey(canceledAt));
  const base = canceledAt.getTime() + RETENTION_DAYS * DAY;
  const fromNotice = (notice ?? now).getTime() + MIN_NOTICE_DAYS * DAY;
  return new Date(Math.max(base, fromNotice));
}

function backupParagraph(): string {
  return 'Entra a NIIX y en «Mi plan» descarga tu respaldo completo (clientes, ventas, abonos, proveedores y bancos en Excel/CSV).';
}

/** Lo corre el programador cada hora. */
export async function runRetention(now = new Date()): Promise<void> {
  const subs = await prisma.subscription.findMany({
    where: { status: 'CANCELED', canceledAt: { not: null }, tenant: { isDemo: false, isPlatform: false } },
    select: { tenantId: true, canceledAt: true, tenant: { select: { name: true, email: true, users: { select: { email: true } } } } },
  });

  for (const sub of subs) {
    try {
      const canceledAt = sub.canceledAt!;
      // La agencia de quien administra la plataforma nunca se borra sola
      if (sub.tenant.users.some((u) => isPlatformAdminEmail(u.email))) continue;

      const deleteAt = await scheduledDeletion(sub.tenantId, canceledAt, now);

      // 1) Primer aviso (en cuanto se detecta la cancelacion)
      if (await claim(sub.tenantId, noticeKey(canceledAt))) {
        const when = fmtDay(await scheduledDeletion(sub.tenantId, canceledAt, now));
        await notifyTenantAdmins(sub.tenantId, {
          title: 'Tu cuenta se canceló',
          body: `Guardamos tus datos hasta el ${when}. Descarga tu respaldo desde «Mi plan».`,
          url: '/cuenta',
          email: {
            subject: 'Tu cuenta de NIIX se canceló: descarga tu respaldo',
            heading: 'Guardamos tus datos por un tiempo',
            paragraphs: [
              `La cuenta de ${sub.tenant.name} está cancelada. Tus datos se guardan hasta el ${when}; después se borran para siempre.`,
              backupParagraph(),
              'Si quieres volver, escríbenos y la reactivamos con todo como lo dejaste.',
            ],
            ctaLabel: 'Descargar mi respaldo',
            tone: 'warn',
          },
        });
        continue;
      }

      // 2) Ultimo aviso, una semana antes (si se paso la fecha sin aviso, se recorre 7 dias)
      const msLeft = deleteAt.getTime() - now.getTime();
      if (msLeft > FINAL_NOTICE_DAYS * DAY) continue;
      const final = await sentAt(sub.tenantId, finalKey(canceledAt));
      if (!final) {
        if (await claim(sub.tenantId, finalKey(canceledAt))) {
          const when = fmtDay(new Date(Math.max(deleteAt.getTime(), now.getTime() + FINAL_NOTICE_DAYS * DAY)));
          await notifyTenantAdmins(sub.tenantId, {
            title: 'Última semana para descargar tus datos',
            body: `El ${when} se borran los datos de tu agencia.`,
            url: '/cuenta',
            email: {
              subject: 'Última semana: tus datos de NIIX se borran pronto',
              heading: 'Última semana para descargar tus datos',
              paragraphs: [`El ${when} se borran para siempre los datos de ${sub.tenant.name}.`, backupParagraph()],
              ctaLabel: 'Descargar mi respaldo',
              tone: 'danger',
            },
          });
        }
        continue;
      }

      // 3) Borrar: ya paso la fecha y el ultimo aviso tiene al menos 7 dias
      if (msLeft > 0 || now.getTime() - final.getTime() < FINAL_NOTICE_DAYS * DAY) continue;
      {
        // Sigue cancelada? (pudo reactivarse entre vueltas)
        const still = await prismaBase.subscription.findFirst({ where: { tenantId: sub.tenantId, status: 'CANCELED' }, select: { id: true } });
        if (!still) continue;

        await prismaBase.$transaction([
          prismaBase.supplierPayment.deleteMany({ where: { tenantId: sub.tenantId } }),
          prismaBase.booking.deleteMany({ where: { tenantId: sub.tenantId } }),
          prismaBase.subscriptionReminder.deleteMany({ where: { tenantId: sub.tenantId } }),
          prismaBase.tenant.delete({ where: { id: sub.tenantId } }),
        ]);
        let files = 0;
        try {
          files = await deleteTenantFiles(sub.tenantId);
        } catch (error) {
          console.error('Retention: files delete failed', sub.tenantId, error);
        }
        await prismaBase.platformAuditLog
          .create({
            data: {
              actorEmail: 'sistema',
              action: 'tenant.auto-delete',
              tenantId: null,
              details: { tenantId: sub.tenantId, name: sub.tenant.name, email: sub.tenant.email, canceledAt: canceledAt.toISOString(), files },
            },
          })
          .catch(() => undefined);
        await notifyPlatformAdmins({
          title: '🗑️ Agencia borrada',
          body: `${sub.tenant.name} llevaba ${RETENTION_DAYS}+ días cancelada; se borraron sus datos.`,
          url: '/admin/bitacora',
        });
        console.warn(`Retention: tenant ${sub.tenantId} (${sub.tenant.name}) deleted after cancellation`);
      }
    } catch (error) {
      console.error('Retention failed for tenant', sub.tenantId, error);
    }
  }
}
