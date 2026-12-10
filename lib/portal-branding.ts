import { tenantHasPlanItem } from './tenant-plan';

/**
 * Link del pie "Hecho con TravelFlow" para los portales de clientes, o null si no va.
 * Las agencias con pagina web en su plan (Pro) lo ven sin la marca de TravelFlow.
 */
export async function madeWithHref(tenantId: string): Promise<string | null> {
  if (await tenantHasPlanItem(tenantId, 'web')) return null;
  const base = (process.env.NEXTAUTH_URL || '').replace(/\/$/, '');
  return base ? `${base}/` : 'https://travelflow.up.railway.app/';
}
