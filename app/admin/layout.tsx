import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getPlatformAdmin } from '@/lib/platform';
import { AdminNav } from '@/components/admin/admin-nav';

// Panel del dueño de TravelFlow: fuera del sistema de las agencias (sin su menu,
// novedades ni avisos). Solo entran los correos de PLATFORM_ADMINS; para el resto
// la pagina "no existe".

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'TravelFlow · Plataforma', robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getPlatformAdmin();
  if (!admin) notFound();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <AdminNav email={admin.email} />
      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
