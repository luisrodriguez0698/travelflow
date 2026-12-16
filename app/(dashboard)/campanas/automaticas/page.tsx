import type { Metadata } from 'next';
import { AutomationsBoard } from '@/components/campaigns/automations-board';

export const metadata: Metadata = { title: 'Campañas automáticas · NIIX' };

// Cumpleaños, despues del viaje y preventas de temporada: salen solas cada dia
export default function CampaignAutomationsPage() {
  return <AutomationsBoard />;
}
