import type { Metadata } from 'next';
import { ResultsBoard } from '@/components/campaigns/results-board';

export const metadata: Metadata = { title: 'Resultados de campañas · NIIX' };

// Cuanto se vendio con las campañas, que plantillas funcionan y el retorno
export default function CampaignResultsPage() {
  return <ResultsBoard />;
}
