import { OffersManager } from '@/components/admin/offers-manager';
import { platformAdminOr404 } from '@/lib/platform';

export const dynamic = 'force-dynamic';

export default async function AdminOffersPage() {
  await platformAdminOr404();
  return <OffersManager />;
}
