import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { rateLimit } from '@/lib/rate-limit';
import { issueEmailVerification } from '@/lib/email-verify';

export const dynamic = 'force-dynamic';

/** Reenvia el correo de confirmacion. */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!rateLimit(`verify-email:${user.id}`, 3, 60 * 60 * 1000).allowed) {
    return NextResponse.json({ error: 'Ya te lo enviamos varias veces. Revisa tu carpeta de spam o intenta más tarde.' }, { status: 429 });
  }
  await issueEmailVerification(user.id);
  return NextResponse.json({ ok: true });
}
