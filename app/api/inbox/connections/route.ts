import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { metaAppId } from '@/lib/meta';
import { canManageShared, userNames } from '@/lib/inbox';
import { saveConnection } from '@/lib/inbox-connect';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { CHANNEL_KEYS, isVisibility, type Channel, type ConnectionDTO } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

/**
 * El boton de un clic solo funciona para quien Meta deja usar la app: mientras
 * esta en modo desarrollo, solo sus evaluadores. Por eso se activa por agencia
 * desde /admin (Tenant.metaOneClick). META_SIGNUP_PUBLIC=true lo muestra a todas
 * (cuando Meta apruebe la app).
 */
async function oneClickAllowed(tenantId: string): Promise<boolean> {
  if (process.env.META_SIGNUP_PUBLIC?.trim() === 'true') return true;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { metaOneClick: true } });
  return !!tenant?.metaOneClick;
}

const metaId = z.string().trim().regex(/^\d{5,25}$/, 'Los IDs de Meta son solo números');

const createSchema = z.object({
  channel: z.enum(CHANNEL_KEYS as [Channel, ...Channel[]]),
  externalId: metaId,
  parentId: metaId.optional().nullable(),
  accessToken: z.string().trim().min(20, 'Pega el token completo').max(1000),
  welcomeText: z.string().trim().max(1000).optional().nullable(),
});

// Canales que ve la persona: los de la agencia y su propio WhatsApp
// (quien administra la configuracion ve todos)
export async function GET() {
  try {
    const access = await inboxAccess();
    const manager = canManageShared(access);
    const rows = await prisma.channelConnection.findMany({
      where: { tenantId: access.tenantId, ...(manager ? {} : { OR: [{ ownerUserId: null }, { ownerUserId: access.userId }] }) },
      orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { conversations: true } } },
    });
    const [names, oneClick] = await Promise.all([userNames(access.tenantId), oneClickAllowed(access.tenantId)]);
    const connections: ConnectionDTO[] = rows.map((c) => ({
      id: c.id,
      channel: c.channel as Channel,
      externalId: c.externalId,
      parentId: c.parentId,
      displayName: c.displayName,
      ownerUserId: c.ownerUserId,
      ownerName: c.ownerUserId ? (names.get(c.ownerUserId) ?? null) : null,
      isDefault: c.isDefault,
      status: c.status,
      lastError: c.lastError,
      welcomeText: c.welcomeText,
      connectedAt: c.connectedAt.toISOString(),
      disconnectedAt: c.disconnectedAt?.toISOString() ?? null,
      conversations: c._count.conversations,
      mine: c.ownerUserId === access.userId,
      visibility: isVisibility(c.visibility) ? c.visibility : 'SUPERVISORS',
    }));
    return NextResponse.json({
      connections,
      canManageShared: manager,
      // Solo si esta configurado (nunca los valores)
      webhookReady: Boolean(process.env.META_APP_SECRET && process.env.META_VERIFY_TOKEN && process.env.ENCRYPTION_KEY),
      // IDs publicos para el boton "Conectar con Facebook" (no son secretos)
      signup: {
        appId: oneClick ? metaAppId() || null : null,
        waConfigId: process.env.META_WA_CONFIG_ID?.trim() || null,
        fbConfigId: process.env.META_FB_CONFIG_ID?.trim() || null,
        graphVersion: process.env.META_GRAPH_VERSION?.trim() || 'v23.0',
      },
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los canales');
  }
}

// Conexion manual (avanzado): IDs y token pegados a mano.
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-connect:${access.userId}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const input = createSchema.parse(await request.json().catch(() => null));
    const saved = await saveConnection(access, {
      channel: input.channel,
      externalId: input.externalId,
      parentId: input.parentId,
      token: input.accessToken,
      welcomeText: input.welcomeText,
    });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo conectar el canal');
  }
}
