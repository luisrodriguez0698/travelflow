import type { Metadata } from 'next';
import { CampaignDetail } from '@/components/campaigns/campaign-detail';

export const metadata: Metadata = { title: 'Campaña · NIIX' };

export default function CampaignPage({ params }: { params: { id: string } }) {
  return <CampaignDetail id={params.id} />;
}
