import { runFixedExpenseReminders } from './fixed-expense-reminders';
import { announceLatestRelease } from './release-announcer';
import { recomputeStaleStorage } from './storage-usage';
import { runSubscriptionReminders } from './billing-notify';

// Programador interno: el servidor de Railway corre todo el tiempo, asi que los
// recordatorios no dependen de configurar un cron externo. Cada tarea es
// idempotente (no repite avisos), asi que correr de mas no hace dano.

const HOUR = 60 * 60 * 1000;
const globalForScheduler = globalThis as unknown as { travelflowScheduler?: boolean };

async function tick() {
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
    // Espacio usado por cada agencia (una vez al dia por agencia)
    await recomputeStaleStorage();
  } catch (error) {
    console.error('Scheduler: storage usage failed', error);
  }
}

export function startScheduler() {
  if (globalForScheduler.travelflowScheduler) return; // una sola vez por proceso
  globalForScheduler.travelflowScheduler = true;
  setTimeout(tick, 60 * 1000); // primer repaso 1 min despues de arrancar
  setInterval(tick, HOUR).unref?.();
}
