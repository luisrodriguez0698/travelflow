import { Suspense } from 'react';
import type { Metadata } from 'next';
import { CampaignWizard } from '@/components/campaigns/campaign-wizard';

export const metadata: Metadata = { title: 'Nueva campaña · NIIX' };

export default function NewCampaignPage() {
  return (
    <Suspense>
      <CampaignWizard />
    </Suspense>
  );
}
