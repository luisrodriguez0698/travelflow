import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getFileUrl } from '@/lib/s3';
import { rateLimit } from '@/lib/rate-limit';
import { InboxError, loadConversation, sendMessage } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { CHAT_IMAGE, fromPrice, imageMime, packageText, parseList, upcoming } from '@/lib/inbox-package';

export const dynamic = 'force-dynamic';

const select = {
  id: true,
  name: true,
  description: true,
  images: true,
  servicesIncluded: true,
  departures: { select: { departureDate: true, returnDate: true, priceAdult: true, priceChild: true, availableSlots: true } },
} as const;

// Paquetes de la agencia para mandarlos por el chat (con su texto ya armado)
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const access = await inboxAccess('edit');
    await loadConversation(params.id, access);
    if (!access.can('destinos')) return NextResponse.json({ packages: [], allowed: false });
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);
    const rows = await prisma.package.findMany({
      where: { tenantId: access.tenantId, ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) },
      select,
      orderBy: { updatedAt: 'desc' },
      take: 30,
    });
    const packages = await Promise.all(
      rows.map(async (p) => {
        const cover = p.images.find((k) => CHAT_IMAGE.test(k)) ?? p.images[0] ?? null;
        const next = upcoming(p)[0];
        return {
          id: p.id,
          name: p.name,
          image: cover ? await getFileUrl(cover).catch(() => null) : null,
          canAttach: !!p.images.find((k) => CHAT_IMAGE.test(k)),
          fromPrice: fromPrice(p),
          nextDeparture: next?.departureDate ?? null,
          includes: parseList(p.servicesIncluded).length,
          text: packageText(p),
        };
      })
    );
    return NextResponse.json({ packages, allowed: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los paquetes');
  }
}

const schema = z.object({
  packageId: z.string().min(1).max(40),
  text: z.string().trim().max(4000).optional(),
  withImage: z.boolean().default(true),
});

// Mandar un paquete: la foto de portada con el texto como pie (o solo texto)
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const access = await inboxAccess('edit');
    if (!access.can('destinos')) throw new InboxError('No tienes permiso para ver paquetes', 403);
    if (!rateLimit(`inbox-send:${access.userId}`, 40, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const input = schema.parse(await request.json().catch(() => null));
    // El paquete debe ser de esta agencia
    const pkg = await prisma.package.findFirst({ where: { id: input.packageId, tenantId: access.tenantId }, select });
    if (!pkg) throw new InboxError('Paquete no encontrado', 404);

    const text = input.text || packageText(pkg);
    const cover = input.withImage ? pkg.images.find((k) => CHAT_IMAGE.test(k)) : undefined;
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
