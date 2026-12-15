import { NextResponse } from 'next/server';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { aiStatus } from '@/lib/ai';

export const dynamic = 'force-dynamic';

/** ¿La agencia tiene Pilo IA en la Bandeja? y cuantos usos lleva este mes. */
export async function GET() {
  try {
    const access = await inboxAccess('view');
    return NextResponse.json(await aiStatus(access.tenantId));
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo consultar Pilo IA');
  }
}
