import { NextRequest } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform';
import { subscribeStaff } from '@/lib/realtime';

// Tiempo real del panel de plataforma: cuando una agencia escribe a soporte,
// la bandeja y el contador se actualizan al instante (sin esperar al repaso).
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEARTBEAT_MS = 25_000;

export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin();
  } catch {
    return new Response('No encontrado', { status: 404 });
  }
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      send('retry: 5000\n\n');
      send('event: ready\ndata: {}\n\n');
      const unsubscribe = subscribeStaff((msg) => send(`event: ${msg.event}\ndata: ${JSON.stringify(msg.data)}\n\n`));
      const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* ya cerrado */
        }
      };
      request.signal.addEventListener('abort', () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
