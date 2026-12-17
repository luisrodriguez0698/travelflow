import type { Metadata } from 'next';
import { CampaignDetail } from '@/components/campaigns/campaign-detail';

export const metadata: Metadata = { title: 'Campaña · NIIX' };

export default async function CampaignPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <CampaignDetail id={params.id} />;
}
