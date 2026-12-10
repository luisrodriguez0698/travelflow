import { getPlatformSettings, stripeConfigured } from '@/lib/platform-core';
import { SettingsForm } from '@/components/admin/settings-form';
import { platformAdminOr404 } from '@/lib/platform';
import { LegalForm } from '@/components/admin/legal-form';
import { AnnouncementForm } from '@/components/admin/announcement-form';
import { getAnnouncement } from '@/lib/announcement';
import { DemoControl } from '@/components/admin/demo-control';
import { demoInfo } from '@/lib/demo-jobs';
import { DEFAULT_PRIVACY, DEFAULT_TERMS, getLegalText } from '@/lib/legal';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  await platformAdminOr404();
  const [settings, terms, privacy, announcement, demo] = await Promise.all([getPlatformSettings(true), getLegalText('terms'), getLegalText('privacy'), getAnnouncement(true), demoInfo()]);
  return (
    <div className="space-y-10">
    <AnnouncementForm initial={announcement} />
    <DemoControl createdAt={demo?.createdAt.toISOString() ?? null} />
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
    <LegalForm terms={terms.text} privacy={privacy.text} defaults={{ terms: DEFAULT_TERMS, privacy: DEFAULT_PRIVACY }} />
    </div>
  );
}
