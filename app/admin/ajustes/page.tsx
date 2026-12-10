import { getPlatformSettings, stripeConfigured } from '@/lib/platform-core';
import { SettingsForm } from '@/components/admin/settings-form';
import { platformAdminOr404 } from '@/lib/platform';
import { LegalForm } from '@/components/admin/legal-form';
import { AnnouncementForm } from '@/components/admin/announcement-form';
import { getAnnouncement } from '@/lib/announcement';
import { DemoControl } from '@/components/admin/demo-control';
import { demoInfo } from '@/lib/demo-jobs';
import { DEFAULT_PRIVACY, DEFAULT_TERMS, getLegalText } from '@/lib/legal';
import { PlatformAccountForm } from '@/components/admin/platform-account-form';
import { isPlatformAdminEmail } from '@/lib/platform-core';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const admin = await platformAdminOr404();
  const [settings, terms, privacy, announcement, demo, platformUsers] = await Promise.all([
    getPlatformSettings(true),
    getLegalText('terms'),
    getLegalText('privacy'),
    getAnnouncement(true),
    demoInfo(),
    prisma.user.findMany({
      where: { tenant: { isPlatform: true }, deletedAt: null },
      select: { email: true, name: true, totpEnabledAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const accounts = platformUsers.map((u) => ({ email: u.email, name: u.name, has2fa: Boolean(u.totpEnabledAt), inEnv: isPlatformAdminEmail(u.email) }));
  return (
    <div className="space-y-10">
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
      <div className="mx-auto max-w-3xl space-y-10">
        <PlatformAccountForm accounts={accounts} currentEmail={admin.email} currentIsPlatform={admin.platformOnly} />
        <AnnouncementForm initial={announcement} />
        <DemoControl createdAt={demo?.createdAt.toISOString() ?? null} />
        <LegalForm terms={terms.text} privacy={privacy.text} defaults={{ terms: DEFAULT_TERMS, privacy: DEFAULT_PRIVACY }} />
      </div>
    </div>
  );
}
