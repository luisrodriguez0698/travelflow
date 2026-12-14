import { Suspense } from 'react';
import { InboxBoard } from '@/components/inbox/inbox-board';

export const metadata = { title: 'Bandeja · NIIX' };

export default function BandejaPage() {
  return (
    <Suspense>
      <InboxBoard />
    </Suspense>
  );
}
