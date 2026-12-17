import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import type { Metadata } from 'next';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Plane } from 'lucide-react';
import { authOptions } from '@/lib/auth-options';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { PAYMENT_METHOD_LABELS, formatMoney } from '@/lib/plans';
import { PrintButton } from '@/components/billing/print-button';

// Recibo imprimible de un pago de la suscripcion (solo de la propia agencia)

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Recibo · NIIX', robots: { index: false } };

const fmt = (d: Date) => format(d, "d 'de' MMMM 'de' yyyy", { locale: es });

export default async function ReceiptPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const user = session?.user as { tenantId?: string; permissions?: string[] } | undefined;
  if (!user?.tenantId) redirect('/login');
  if (!can(user.permissions ?? [], 'configuracion')) notFound();

  const payment = await prisma.subscriptionPayment.findFirst({
    where: { id: params.id, tenantId: user.tenantId },
    include: { tenant: { select: { name: true, email: true, phone: true, address: true, subscription: { select: { plan: { select: { name: true } } } } } } },
  });
  if (!payment) notFound();

  const planName = payment.tenant.subscription?.plan?.name;
  const folio = payment.id.slice(-8).toUpperCase();

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex justify-end gap-2 print:hidden">
          {payment.receiptUrl && (
            <a href={payment.receiptUrl} target="_blank" rel="noopener noreferrer" className="rounded-md border bg-white px-3 py-2 text-sm hover:bg-slate-50">
              Ver factura de Stripe
            </a>
          )}
          <PrintButton />
        </div>

        <div className="rounded-xl bg-white p-8 shadow-sm print:shadow-none">
          <div className="flex items-start justify-between gap-4 border-b pb-6">
            <div className="flex items-center gap-2 text-xl font-bold">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white">
                <Plane className="h-5 w-5" />
              </span>
              NIIX
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Recibo de pago</p>
              <p className="text-sm text-slate-500">Folio {folio}</p>
              <p className="text-sm text-slate-500">{fmt(payment.paidAt)}</p>
            </div>
          </div>

          <div className="grid gap-6 py-6 text-sm sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Recibimos de</p>
              <p className="font-semibold">{payment.tenant.name}</p>
              <p className="text-slate-600">{payment.tenant.email}</p>
              {payment.tenant.phone && <p className="text-slate-600">{payment.tenant.phone}</p>}
              {payment.tenant.address && <p className="whitespace-pre-line text-slate-600">{payment.tenant.address}</p>}
            </div>
            <div className="sm:text-right">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Forma de pago</p>
              <p className="font-semibold">{PAYMENT_METHOD_LABELS[payment.method as keyof typeof PAYMENT_METHOD_LABELS] ?? payment.method}</p>
              {payment.reference && <p className="text-slate-600">Referencia: {payment.reference}</p>}
            </div>
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="border-y text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="py-2 font-semibold">Concepto</th>
                <th className="py-2 text-right font-semibold">Importe</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="py-3">
                  Suscripción a NIIX{planName ? ` · Plan ${planName}` : ''}
                  {payment.periodStart && payment.periodEnd && (
                    <span className="block text-xs text-slate-500">
                      Periodo: {fmt(payment.periodStart)} al {fmt(payment.periodEnd)}
                    </span>
                  )}
                  {payment.notes && <span className="block text-xs text-slate-500">{payment.notes}</span>}
                </td>
                <td className="py-3 text-right tabular-nums">{formatMoney(payment.amount, payment.currency)}</td>
              </tr>
            </tbody>
          </table>

          <div className="mt-4 flex justify-end">
            <div className="w-56 space-y-1 text-sm">
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Total pagado</span>
                <span className="tabular-nums">{formatMoney(payment.amount, payment.currency)}</span>
              </div>
            </div>
          </div>

          <p className="mt-10 text-center text-xs text-slate-400">Gracias por confiar en NIIX. Este recibo no es un comprobante fiscal.</p>
        </div>
      </div>
    </div>
  );
}
