import type { Metadata } from 'next';
import { getLegalText, LEGAL_TITLES } from '@/lib/legal';
import { LegalDocument } from '@/components/legal-document';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: `${LEGAL_TITLES.terms} · TravelFlow` };

export default async function Page() {
  const { text, updatedAt } = await getLegalText('terms');
  return <LegalDocument title={LEGAL_TITLES.terms} text={text} updatedAt={updatedAt} />;
}
