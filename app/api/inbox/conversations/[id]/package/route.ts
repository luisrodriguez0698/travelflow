import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getFileUrl } from '@/lib/s3';
import { rateLimit } from '@/lib/rate-limit';
import { InboxError, loadConversation, sendMessage } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { CHAT_IMAGE, chatPackages, imageMime } from '@/lib/inbox-package';

export const dynamic = 'force-dynamic';

// Los hoteles los ve quien vende, cotiza o maneja el catalogo (igual que la pantalla de Hoteles)
const canHotels = (access: { can: (m: string) => boolean }) => access.can('destinos') || access.can('ventas') || access.can('cotizaciones');

// Plantillas, destinos y paquetes de la agencia para mandarlos por el chat (texto ya armado)
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    await loadConversation(params.id, access);
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);
    const list = await chatPackages(access.tenantId, { q, canCatalog: access.can('destinos'), canHotels: canHotels(access) });
    const url = (k: string) => (/^https?:\/\//.test(k) ? Promise.resolve(k) : getFileUrl(k).catch(() => null));
    const packages = await Promise.all(
      list.map(async (p) => ({
        ref: p.ref,
        kind: p.kind,
        name: p.name,
        image: p.imageKey ? await url(p.imageKey) : null,
        subtitle: p.subtitle ?? null,
        hotel: p.hotel ? { ...p.hotel, images: (await Promise.all(p.hotel.images.slice(0, 6).map(url))).filter((x): x is string => !!x) } : null,
        canAttach: !!p.imageKey && CHAT_IMAGE.test(p.imageKey),
        fromPrice: p.fromPrice,
        nextDeparture: p.nextDeparture,
        includes: p.includes.length,
        text: p.text,
      }))
    );
    return NextResponse.json({ packages, allowed: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los paquetes');
  }
}

const schema = z.object({
  ref: z.string().regex(/^(template|destination|package|hotel):[\w-]{5,40}$/, 'Paquete no válido'),
  text: z.string().trim().max(4000).optional(),
  withImage: z.boolean().default(true),
});

// Mandar un paquete: la foto (si tiene) con el texto como pie, o solo el texto
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-send:${access.userId}`, 40, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const input = schema.parse(await request.json().catch(() => null));
    // Debe ser de esta agencia (y del catalogo solo con permiso de Destinos)
    const [pkg] = await chatPackages(access.tenantId, { ref: input.ref, canCatalog: access.can('destinos'), canHotels: canHotels(access) });
    if (!pkg) throw new InboxError('Paquete no encontrado', 404);

    const text = input.text || pkg.text;
    const cover = input.withImage && pkg.imageKey && CHAT_IMAGE.test(pkg.imageKey) ? pkg.imageKey : null;
    const by = { userId: access.userId, sender: 'USER' as const };
    const messages = [];
    if (cover) {
      const ext = imageMime(cover) === 'image/png' ? 'png' : 'jpg';
      const file = { key: cover, name: `${pkg.name.slice(0, 100)}.${ext}`, type: imageMime(cover), size: 1 };
      // WhatsApp corta el pie de foto en 1024: si es mas largo va en un mensaje aparte
      if (text.length <= 1000) {
        messages.push(await sendMessage(conv.id, { text, file }, by));
        return NextResponse.json({ messages });
      }
      messages.push(await sendMessage(conv.id, { file }, by));
    }
    messages.push(await sendMessage(conv.id, { text }, by));
    return NextResponse.json({ messages });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo enviar el paquete');
  }
}
