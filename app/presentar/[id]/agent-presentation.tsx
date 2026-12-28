'use client';

import { useRouter } from 'next/navigation';
import type { QuoteData } from '@/lib/client-portal';
import { QuotePresentation } from '@/components/presentation/quote-presentation';

export function AgentPresentation({ data, backHref }: { data: QuoteData; backHref: string }) {
  const router = useRouter();
  return <QuotePresentation data={data} mode="agent" onClose={() => router.push(backHref)} />;
}
