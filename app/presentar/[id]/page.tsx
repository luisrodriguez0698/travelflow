import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { requireAccess } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { loadQuoteData } from '@/lib/client-portal';
import { AgentPresentation } from './agent-presentation';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Presentación',
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Presentacion de una cotizacion a pantalla completa para mostrarla frente al cliente.
 * Solo personal de la agencia con permiso de cotizaciones (y solo las que puede ver).
 */
export default async function PresentQuotePage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  let scope: { tenantId: string; createdBy?: string };
  try {
    scope = (await requireAccess('cotizaciones')).bookingScope;
  } catch {
    redirect(`/login?callbackUrl=${encodeURIComponent(`/presentar/${id}`)}`);
  }
  if (!/^[\w-]{10,40}$/.test(id)) notFound();
  const quote = await prisma.booking.findFirst({ where: { id, ...scope, type: 'QUOTATION' }, select: { id: true } });
  if (!quote) notFound();
  // Mismos datos que ve el cliente en su link (sin costos ni ganancia); no cuenta como visita
  const data = await loadQuoteData(quote.id);
  if (!data) notFound();
  return <AgentPresentation data={data} backHref={`/quotations/${quote.id}`} />;
}
