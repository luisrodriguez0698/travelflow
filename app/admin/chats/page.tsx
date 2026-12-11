import { Suspense } from 'react';
import { platformAdminOr404 } from '@/lib/platform';
import { SupportInbox, SupportInboxHeader } from '@/components/admin/support-inbox';

export const dynamic = 'force-dynamic';

export default async function AdminChatsPage() {
  await platformAdminOr404();
  return (
    <div>
      <SupportInboxHeader />
      <Suspense>
        <SupportInbox />
      </Suspense>
    </div>
  );
}
