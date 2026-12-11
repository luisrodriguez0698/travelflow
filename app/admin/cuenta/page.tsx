import { platformAdminOr404 } from '@/lib/platform';
import { AdminAccount } from '@/components/admin/admin-account';

export const dynamic = 'force-dynamic';

export default async function AdminAccountPage() {
  await platformAdminOr404();
  return <AdminAccount />;
}
