import { getPlatformSettings, stripeConfigured } from '@/lib/platform-core';
import { SettingsForm } from '@/components/admin/settings-form';
import { platformAdminOr404 } from '@/lib/platform';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  await platformAdminOr404();
  const settings = await getPlatformSettings(true);
  return (
    <SettingsForm
      initial={settings}
      stripe={{
        configured: stripeConfigured(),
        hasSecret: Boolean(process.env.STRIPE_SECRET_KEY),
        hasWebhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
        testMode: (process.env.STRIPE_SECRET_KEY ?? '').startsWith('sk_test_'),
      }}
      webhookPath="/api/billing/webhook"
    />
  );
}
