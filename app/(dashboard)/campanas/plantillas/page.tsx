import type { Metadata } from 'next';
import { TemplatesBoard } from '@/components/campaigns/templates-board';

export const metadata: Metadata = { title: 'Plantillas de WhatsApp · NIIX' };

export default function CampaignTemplatesPage() {
  return <TemplatesBoard />;
}
