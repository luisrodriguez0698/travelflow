import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getPlatformAdmin, logAdminDenied } from '@/lib/platform';
import { AdminShell } from '@/components/admin/admin-shell';
import { TwoFactorGate } from '@/components/admin/two-factor-gate';

// Panel del dueño de NIIX: fuera del sistema de las agencias (sin su menu,
// novedades ni avisos). Solo entran los correos de PLATFORM_ADMINS; para el resto
// la pagina "no existe".

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'NIIX · Plataforma', robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getPlatformAdmin();
  if (!admin) {
    await logAdminDenied();
    notFound();
  }

  return (
    <AdminShell email={admin.email} platformOnly={admin.platformOnly}>
      {/* El panel controla todas las agencias: sin verificacion en dos pasos no se abre */}
      {admin.has2fa ? children : <TwoFactorGate />}
    </AdminShell>
  );
}
