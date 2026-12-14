import Link from 'next/link';
import { FileCheck2 } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { formatMoney, PAYMENT_METHOD_LABELS } from '@/lib/plans';
import { CFDI_USES, TAX_REGIMES, satLabel } from '@/lib/sat';
import { SectionCard, fmtDate } from '@/components/admin/ui';
import { InvoiceButton } from '@/components/admin/tenant-actions';

export const dynamic = 'force-dynamic';

// Pagos de agencias que pidieron factura: las pendientes primero
export default async function AdminInvoicesPage() {
  await platformAdminOr404();
  const since = new Date(Date.now() - 180 * 86_400_000);
  const payments = await prisma.subscriptionPayment.findMany({
    where: { paidAt: { gte: since }, OR: [{ tenant: { fiscalProfile: { isNot: null } } }, { invoiceFolio: { not: null } }] },
    orderBy: { paidAt: 'desc' },
    take: 300,
    include: { tenant: { select: { id: true, name: true, fiscalProfile: true } } },
  });
  const pending = payments.filter((p) => !p.invoiceFolio);
  const issued = payments.filter((p) => p.invoiceFolio);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Facturas</h1>
        <p className="text-sm text-muted-foreground">
          Pagos de agencias que dieron sus datos fiscales. Emite la factura en tu sistema de facturación y adjunta aquí el folio: la agencia recibe el aviso y la
          descarga desde «Mi plan».
        </p>
      </div>

      <SectionCard title={`Por emitir (${pending.length})`}>
        {pending.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <FileCheck2 className="h-4 w-4 text-emerald-500" /> Todo facturado. 🎉
          </p>
        ) : (
          <ul className="-my-2 divide-y">
            {pending.map((p) => {
              const f = p.tenant.fiscalProfile;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <Link href={`/admin/agencias/${p.tenant.id}`} className="font-medium hover:underline">
                      {p.tenant.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      <b className="text-foreground">{formatMoney(p.amount, p.currency)}</b> · {fmtDate(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method}
                    </p>
                    {f && (
                      <p className="mt-1 break-words text-xs">
                        <span className="select-all font-mono">{f.rfc}</span> · <span className="select-all">{f.legalName}</span> · {satLabel(TAX_REGIMES, f.taxRegime)} · {satLabel(CFDI_USES, f.cfdiUse)} · CP{' '}
                        <span className="select-all">{f.zipCode}</span> · <span className="select-all">{f.email}</span>
                      </p>
                    )}
                  </div>
                  <InvoiceButton tenantId={p.tenant.id} paymentId={p.id} folio={null} url={null} />
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Emitidas (últimos 6 meses)">
        {issued.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Aún no adjuntas facturas.</p>
        ) : (
          <ul className="-my-2 divide-y">
            {issued.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/admin/agencias/${p.tenant.id}`} className="font-medium hover:underline">
                    {p.tenant.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {formatMoney(p.amount, p.currency)} · pagado el {fmtDate(p.paidAt)} · facturado el {fmtDate(p.invoicedAt)}
                  </span>
                </span>
                <InvoiceButton tenantId={p.tenant.id} paymentId={p.id} folio={p.invoiceFolio} url={p.invoiceUrl} />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
