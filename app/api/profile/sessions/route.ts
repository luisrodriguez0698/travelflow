import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// "Cerrar sesion en todos lados": sube el numero de sesion del usuario y todas sus
// sesiones abiertas (celular, otra computadora...) se cierran en su siguiente clic.
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!rateLimit(`sessions:${user.id}`, 5, 15 * 60 * 1000).allowed) {
    return NextResponse.json({ error: 'Espera unos minutos.' }, { status: 429 });
  }
  await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
  return NextResponse.json({ ok: true });
}
