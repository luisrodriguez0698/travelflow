import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { Plane } from 'lucide-react';
import { authOptions } from '@/lib/auth-options';
import { findSharedQuote, loadQuoteData as loadQuoteDataRaw } from '@/lib/client-portal';
import { isBotUserAgent, registerQuoteView } from '@/lib/quote-tracking';
import { QuotePortal } from '@/components/portal/quote-portal';
import { madeWithHref } from '@/lib/portal-branding';

export const dynamic = 'force-dynamic';

const APP_HOSTNAME = process.env.NEXT_PUBLIC_APP_HOSTNAME ?? 'localhost';

/** El link vale en el dominio del sistema y en el dominio propio de SU agencia. */
function hostAllowed(host: string, customDomain: string | null) {
  if (host === APP_HOSTNAME || host.endsWith(`.${APP_HOSTNAME}`) || host.startsWith('localhost') || host.startsWith('127.0.0.1')) return true;
  if (!customDomain) return false;
  const domain = customDomain.toLowerCase();
  return host === domain || host === `www.${domain}`;
}

// generateMetadata y la pagina piden lo mismo: una sola consulta por request
const loadQuoteData = cache(loadQuoteDataRaw);

const currentHost = async () => ((await headers()).get('host') ?? '').split(':')[0].toLowerCase();

// Vista previa al pegar el link en WhatsApp: "Tu viaje a Cancún" + foto del hotel.
// Nunca se indexa en buscadores.
export async function generateMetadata(props: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const params = await props.params;
  const base: Metadata = { title: 'Tu cotización', robots: { index: false, follow: false, nocache: true } };
  const quote = await findSharedQuote(params.token);
  if (!quote || quote.type !== 'QUOTATION' || quote.status === 'CANCELLED' || !hostAllowed(await currentHost(), quote.tenant.customDomain)) return base;
  const data = await loadQuoteData(quote.id);
  if (!data) return base;
  const title = data.destination ? `Tu viaje a ${data.destination} ✈️` : 'Tu cotización de viaje ✈️';
  const description = `${data.agency.name} preparó esta cotización para ${data.clientName.split(/\s+/)[0]}. Mírala aquí.`;
  const image = data.hotels.find((h) => h.images.length > 0)?.images[0] ?? data.agency.logo ?? undefined;
  return {
    ...base,
    title,
    description,
    openGraph: { title, description, type: 'website', ...(image ? { images: [{ url: image }] } : {}) },
  };
}

function Unavailable() {
  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-gradient-to-br from-indigo-600 via-sky-500 to-cyan-400 p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-8 text-center text-slate-700 shadow-2xl">
        <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center">
          <Plane className="w-7 h-7 -rotate-45" />
        </div>
        <h1 className="text-lg font-bold">Esta cotización ya no está disponible</h1>
        <p className="text-sm text-slate-500 mt-2">Pide a tu agencia de viajes que te comparta una cotización actualizada.</p>
      </div>
    </div>
  );
}

export default async function QuotePortalPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const { token } = params;
  const quote = await findSharedQuote(token);
  if (!quote || !hostAllowed(await currentHost(), quote.tenant.customDomain)) return <Unavailable />;
  // Ya se convirtio en venta: el link lleva al portal de su viaje
  if (quote.type === 'SALE') redirect(`/v/${token}`);
  if (quote.status === 'CANCELLED') return <Unavailable />;

  const data = await loadQuoteData(quote.id);
  if (!data) return <Unavailable />;

  // Alguien de la agencia revisando el link: se ve igual pero no cuenta como visita
  const session = await getServerSession(authOptions);
  const staffTenant = (session?.user as { tenantId?: string } | undefined)?.tenantId;
  const preview = !!staffTenant && staffTenant === quote.tenantId;

  if (!preview && !isBotUserAgent((await headers()).get('user-agent'))) {
    await registerQuoteView(quote.id);
  }

  return <QuotePortal data={data} token={token} preview={preview} madeWith={await madeWithHref(quote.tenantId)} />;
}
