import { Suspense } from 'react';
import type { Metadata } from 'next';
import { CampaignsBoard } from '@/components/campaigns/campaigns-board';

export const metadata: Metadata = { title: 'Campañas de WhatsApp · NIIX' };

// Campañas: promociones por WhatsApp con plantillas aprobadas por Meta
export default function CampaignsPage() {
  return (
    <Suspense>
      <CampaignsBoard />
    </Suspense>
  );
}
