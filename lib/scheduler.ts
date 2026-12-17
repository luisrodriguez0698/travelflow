import { runFixedExpenseReminders } from './fixed-expense-reminders';
import { announceLatestRelease } from './release-announcer';
import { recomputeStaleStorage } from './storage-usage';
import { runSubscriptionReminders } from './billing-notify';
import { runDiscountEndings, runOnboardingNudges } from './account-jobs';
import { refreshDemoIfStale } from './demo-jobs';
import { runDigests } from './digest';
import { runRetention } from './retention';
import { runChatReminders, runChatRetention } from './chat';
import { processPendingWebhooks } from './inbox';
import { runWaPaymentReminders } from './wa-reminders';
import { runAgendaReminders } from './agenda-events';
import { runScheduledInbox } from './inbox-scheduled';
import { runCampaigns } from './campaigns';
import { runCashAlerts } from './cash-boxes';
import { purgeSecurityEvents, runSecurityAlerts } from './security-events';

// Programador interno: el servidor de Railway corre todo el tiempo, asi que los
// recordatorios no dependen de configurar un cron externo. Cada tarea es
// idempotente (no repite avisos), asi que correr de mas no hace dano.

const HOUR = 60 * 60 * 1000;
const globalForScheduler = globalThis as unknown as { travelflowScheduler?: boolean };

async function tick() {
  try {
    // Efectivo que alguien trae mas dias de los permitidos (una vez al dia por agencia)
    await runCashAlerts();
  } catch (error) {
    console.error('Scheduler: cash alerts failed', error);
  }
  try {
    await runFixedExpenseReminders();
  } catch (error) {
    console.error('Scheduler: fixed expense reminders failed', error);
  }
  try {
    // Novedades de la version publicada (solo la primera vez)
    await announceLatestRelease();
  } catch (error) {
    console.error('Scheduler: release announcement failed', error);
  }
  try {
    // Recordatorios de prueba y pago de las agencias (no se repiten)
    await runSubscriptionReminders();
  } catch (error) {
    console.error('Scheduler: subscription reminders failed', error);
  }
  try {
    // Descuentos por meses: aviso antes de terminar y regreso al precio normal
    await runDiscountEndings();
  } catch (error) {
    console.error('Scheduler: discount endings failed', error);
  }
  try {
    // Agencias nuevas sin ventas a los 3 dias: un empujon amable
    await runOnboardingNudges();
  } catch (error) {
    console.error('Scheduler: onboarding nudges failed', error);
  }
  try {
    // Agencia de demostracion: datos frescos (fechas de hoy) una vez al dia
    await refreshDemoIfStale();
  } catch (error) {
    console.error('Scheduler: demo refresh failed', error);
  }
  try {
    // Resumen semanal/mensual por correo (lunes y dia 1, desde las 8 a.m.)
    await runDigests();
  } catch (error) {
    console.error('Scheduler: digests failed', error);
  }
  try {
    // Agencias canceladas: avisos para descargar respaldo y borrado a los 90 dias
    await runRetention();
  } catch (error) {
    console.error('Scheduler: retention failed', error);
  }
  try {
    // Chat: soporte a los 7 dias sin mensajes; equipo segun lo que eligio cada agencia
    await runChatRetention();
  } catch (error) {
    console.error('Scheduler: chat retention failed', error);
  }
  try {
    // WhatsApp: recordatorios de abonos con plantilla (respeta el limite mensual del plan)
    await runWaPaymentReminders();
  } catch (error) {
    console.error('Scheduler: WhatsApp reminders failed', error);
  }
  try {
    // Espacio usado por cada agencia (una vez al dia por agencia)
    await recomputeStaleStorage();
  } catch (error) {
    console.error('Scheduler: storage usage failed', error);
  }
  try {
    // Eventos de seguridad de mas de 90 dias
    await purgeSecurityEvents();
  } catch (error) {
    console.error('Scheduler: security events purge failed', error);
  }
}

export function startScheduler() {
  if (globalForScheduler.travelflowScheduler) return; // una sola vez por proceso
  globalForScheduler.travelflowScheduler = true;
  setTimeout(tick, 60 * 1000); // primer repaso 1 min despues de arrancar
  setInterval(tick, HOUR).unref?.();
  // Recordatorios del chat: a la hora que se pidieron (revisa cada minuto)
  setInterval(() => {
    runChatReminders().catch((error) => console.error('Scheduler: chat reminders failed', error));
    // Agenda: avisos de reuniones y eventos (los minutos antes que eligio cada quien)
    runAgendaReminders().catch((error) => console.error('Scheduler: agenda reminders failed', error));
    // Bandeja: mensajes programados que ya les toco salir
    runScheduledInbox().catch((error) => console.error('Scheduler: scheduled inbox messages failed', error));
    // Campañas de WhatsApp: la siguiente tanda de cada una (respeta horario y limites de Meta)
    runCampaigns().catch((error) => console.error('Scheduler: campaigns failed', error));
  }, 60 * 1000).unref?.();
  // Bandeja omnicanal: eventos de Meta que no se pudieron procesar al llegar
  // Seguridad: picos de intentos fallidos o accesos indebidos → aviso al dueño de NIIX
  setInterval(() => {
    runSecurityAlerts().catch((error) => console.error('Scheduler: security alerts failed', error));
  }, 5 * 60 * 1000).unref?.();
  setInterval(() => {
    processPendingWebhooks().catch((error) => console.error('Scheduler: inbox webhooks failed', error));
  }, 2 * 60 * 1000).unref?.();
}
