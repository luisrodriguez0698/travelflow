import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth-options';
import { Sidebar } from '@/components/sidebar';
import { Navbar } from '@/components/navbar';
import { BottomNav } from '@/components/bottom-nav';
import { SaveFeedbackHost } from '@/components/save-feedback';
import { SidebarProvider, SIDEBAR_COOKIE } from '@/components/sidebar-context';
import { DashboardContent } from './dashboard-content';
import { RealtimeProvider } from '@/components/realtime-provider';
import { Celebrations } from '@/components/celebrations';
import { UpdateBanner, WhatsNew } from '@/components/app-updates';
import { WhatsAppLinkHandler } from '@/components/whatsapp-link-handler';
import { Breadcrumbs, NavTrailTracker } from '@/components/nav-trail';
import { SalePeekHost } from '@/components/sale-peek';
import { HelpFeedbackHost } from '@/components/help-feedback';
import { SectionTabs } from '@/components/section-tabs';
import { PageIntro } from '@/components/page-intro';
import { PlanWarning } from '@/components/billing/plan-warning';
import { getTenantAccess } from '@/lib/tenant-plan';
import { getAnnouncement } from '@/lib/announcement';
import { AnnouncementBanner } from '@/components/announcement-banner';
import { DemoBar } from '@/components/demo-bar';
import { EmailVerifyBanner } from '@/components/email-verify-banner';
import { ViewAsBanner } from '@/components/view-as-banner';
import { LazyCobrowse as Cobrowse, LazyCommandPalette as CommandPalette } from '@/components/lazy-layout';
import { ChatWidget } from '@/components/chat/chat-widget';
import { InboxDock } from '@/components/inbox/inbox-dock';
import { prisma } from '@/lib/prisma';
import { PageTransition } from '@/components/page-transition';
import { ActivityBar } from '@/components/activity-bar';
import { SentryIdentify } from '@/components/sentry-identify';
import { SeasonalBackdrop } from '@/components/seasonal';
import { AppSplash } from '@/components/app-splash';

// La pantalla de carga sale al instante; mientras, el servidor revisa la sesion y el plan
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppSplash />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}

async function DashboardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect('/login');
  }

  // Usuario desactivado/eliminado con sesion abierta: el login cierra la sesion
  if ((session.user as any)?.disabled) {
    redirect('/login?disabled=1');
  }

  // Sesion cerrada desde otro lado (cambio de contraseña o "cerrar sesion en todos lados")
  if ((session.user as any)?.revoked) {
    redirect('/login?expired=1');
  }

  // Cuenta solo del panel de la plataforma: no tiene agencia, va directo a /admin
  if ((session.user as any)?.platformOnly && !(session.user as any)?.viewAs) {
    redirect('/admin');
  }

  // Plan de la agencia (leido de la base de datos, no de la cookie): bloqueada = solo "Mi plan"
  const tenantId = (session.user as any)?.tenantId as string | undefined;
  const planAccess = tenantId ? await getTenantAccess(tenantId) : { blocked: null, warning: null };
  const announcement = await getAnnouncement();
  // Correo sin confirmar (solo cuentas nuevas: las anteriores no tienen token pendiente)
  const userId = (session.user as any)?.id as string | undefined;
  const pendingEmail = userId
    ? await prisma.user.findFirst({ where: { id: userId, emailVerifyToken: { not: null }, emailVerifiedAt: null }, select: { email: true } })
    : null;
  if (planAccess.blocked) {
    redirect('/cuenta');
  }
  // Menu abierto o solo iconos, como lo dejo la persona (sin brinco al abrir el sistema)
  const sidebarPref = (await cookies()).get(SIDEBAR_COOKIE)?.value;
  const initialCollapsed = sidebarPref === undefined ? undefined : sidebarPref !== '0';

  return (
    // Una sola conexion de tiempo real (SSE) para todo el sistema
    <RealtimeProvider>
    <SentryIdentify />
    <SidebarProvider initialCollapsed={initialCollapsed}>
      {/* Fondo de pagina: gris muy claro / el tono mas oscuro del tema (las tarjetas resaltan encima) */}
      {/* isolate: lo que va detras (degradado, nieve) se pinta sobre el fondo y debajo de las tarjetas */}
      <div className="min-h-screen bg-[var(--page-bg)] relative isolate">
        {/* tf-enter-*: entrada suave solo al abrir el sistema (el layout no se vuelve a montar al navegar) */}
        <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_80%_50%_at_50%_-20%,rgba(59,130,246,0.08),transparent)] dark:bg-[radial-gradient(ellipse_80%_50%_at_50%_-20%,rgba(59,130,246,0.15),transparent)]" />
        {/* Decoracion de temporada (nieve en Navidad, cempasuchil en Dia de Muertos…) */}
        <SeasonalBackdrop />
        <Sidebar />
        <DashboardContent>
          <Navbar />
          {/* pb: barra inferior (64px) + zona del gesto de inicio del iPhone */}
          <main className="px-3 py-4 sm:p-4 lg:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-6">
            {/* Camino real que siguio la persona (Deudas › Bedsonline › Venta) */}
            <Breadcrumbs />
            {(session.user as any)?.viewAs && <ViewAsBanner tenantId={(session.user as any).viewAs} name={(session.user as any).viewAsName ?? 'la agencia'} />}
            {/* Vista compartida con soporte: cursores y pantalla de cada quien (solo mientras soporte ve) */}
            {(session.user as any)?.viewAs ? (
              <Cobrowse mode="support" tenantId={(session.user as any).viewAs} />
            ) : (
              tenantId && !(session.user as any)?.demo && <Cobrowse mode="agency" tenantId={tenantId} />
            )}
            {/* Chat: equipo (segun el plan) y Soporte NIIX. Soporte viendo la agencia no lo ve */}
            {tenantId && !(session.user as any)?.viewAs && !(session.user as any)?.demo && <ChatWidget />}
            {/* Chats de la Bandeja flotando (para cotizar o vender sin perder la conversacion) */}
            {tenantId && !(session.user as any)?.viewAs && <InboxDock />}
            {/* Aviso de la plataforma (mantenimiento, novedades) */}
            <AnnouncementBanner announcement={announcement} />
            {(session.user as any)?.demo && <DemoBar />}
            {pendingEmail && !(session.user as any)?.viewAs && <EmailVerifyBanner email={pendingEmail.email} />}
            {/* Prueba por terminar o pago vencido */}
            {planAccess.warning && <PlanWarning text={planAccess.warning} />}
            {/* Pestañas de la seccion (Ventas · Torre de control · Metas...) */}
            <SectionTabs />
            {/* Pilo: "¿Qué ves aquí?" la primera vez en cada pantalla */}
            <PageIntro />
            {/* Deslizar/aparecer al cambiar de pagina (no vuelve a montar nada) */}
            <PageTransition>{children}</PageTransition>
          </main>
        </DashboardContent>
        <BottomNav />
        {/* "Trabajando…": al cambiar de pagina y al guardar/eliminar/enviar */}
        <ActivityBar />
        {/* Confeti y felicitaciones en vivo (metas alcanzadas) */}
        <Celebrations />
        {/* Buscador global (Ctrl+K) */}
        <CommandPalette />
        {/* Aviso de version nueva y "¿Qué hay de nuevo?" */}
        <UpdateBanner />
        {/* Links de WhatsApp: WhatsApp Web en computadora (emojis correctos) */}
        <WhatsAppLinkHandler />
        {/* Vistazo rapido de una venta (panel lateral) */}
        <SalePeekHost />
        <HelpFeedbackHost />
        {/* Palomita en el boton Guardar y fila iluminada al volver a la lista */}
        <SaveFeedbackHost />
        <Suspense fallback={null}>
          <NavTrailTracker />
        </Suspense>
        <Suspense fallback={null}>
          <WhatsNew />
        </Suspense>
      </div>
    </SidebarProvider>
    </RealtimeProvider>
  );
}
