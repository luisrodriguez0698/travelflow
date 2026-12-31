import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth-options';
import { LandingPage } from '@/components/landing/landing-page';
import { getPublicPlans } from '@/lib/public-plans';
import { getPlatformSettings } from '@/lib/platform-core';
import { demoInfo } from '@/lib/demo-jobs';

export default async function HomePage() {
  const session = await getServerSession(authOptions);

  if (session) {
    redirect('/dashboard');
  }

  // Precios: solo si estan encendidos en /admin/ajustes y hay planes visibles
  const settings = await getPlatformSettings();
  const plans = settings.showPricing ? await getPublicPlans() : [];

  const demo = await demoInfo();

  // Bandeja y Campañas: ocultas, «Próximamente», «Beta» o normales segun /admin/ajustes
  const upcoming = { inbox: settings.landingInbox, campaigns: settings.landingCampaigns };

  return <LandingPage plans={plans} hasDemo={Boolean(demo)} upcoming={upcoming} />;
}
