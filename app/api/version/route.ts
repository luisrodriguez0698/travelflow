import { NextResponse } from 'next/server';

// Version publicada (el commit del build). La app abierta la compara con la suya
// para mostrar "Hay una nueva versión". No revela nada mas.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ version: process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev' }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
}
