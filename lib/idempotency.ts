import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

// Guardado "a prueba de reintentos": el formulario manda la cabecera Idempotency-Key
// (una por formulario). Si la misma llave llega dos veces (se cayo el internet despues
// de que el servidor ya guardo, doble clic, reintento automatico), no se crea otra vez:
// se devuelve lo que ya se creo. La llave se aparta en la base con un indice unico,
// asi que funciona aunque haya varios servidores atendiendo a la vez.

const HEADER = 'idempotency-key';
const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
/** Un guardado que lleva mas de esto sin terminar se considera caido y se puede retomar. */
const STALE_MS = 2 * 60 * 1000;
const KEEP_DAYS = 7;

export type IdempotencyScope = 'quotation' | 'sale' | 'payment' | 'inbox-message' | 'chat-message' | 'sale-charge' | 'charge-payment' | 'reschedule';

interface Options {
  /** Id de lo creado, sacado de la respuesta exitosa (por defecto `body.id`). */
  idOf?: (body: Record<string, unknown>) => string | undefined;
  /** Respuesta cuando la llave ya se uso (por defecto `{ id, replayed: true }`). */
  replay?: (resultId: string) => NextResponse | Promise<NextResponse>;
}

type Claim = { status: 'new' } | { status: 'done'; resultId: string } | { status: 'busy' };

async function claim(tenantId: string, key: string, scope: IdempotencyScope): Promise<Claim> {
  try {
    await prisma.idempotencyKey.create({ data: { tenantId, key, scope } });
    // Limpieza ocasional de llaves viejas (barata: usa el indice por fecha)
    if (Math.random() < 0.02) {
      prisma.idempotencyKey
        .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } })
        .catch(() => {});
    }
    return { status: 'new' };
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
  }
  // La llave ya existe: ya se guardo, se esta guardando, o se quedo a medias
  const row = await prisma.idempotencyKey.findUnique({ where: { tenantId_key: { tenantId, key } } });
  if (!row || row.scope !== scope) return { status: 'busy' };
  if (row.resultId) return { status: 'done', resultId: row.resultId };
  if (Date.now() - row.createdAt.getTime() < STALE_MS) return { status: 'busy' };
  // Quedo a medias (el servidor se cayo): se retoma solo si nadie mas la tomo antes
  const taken = await prisma.idempotencyKey.updateMany({
    where: { id: row.id, resultId: null, createdAt: row.createdAt },
    data: { createdAt: new Date() },
  });
  return taken.count === 1 ? { status: 'new' } : { status: 'busy' };
}

/**
 * Envuelve un POST que crea algo (respuesta 200/201). Sin cabecera, se comporta igual que antes.
 */
export async function withIdempotency(
  request: NextRequest,
  scope: IdempotencyScope,
  tenantId: () => Promise<string>,
  create: () => Promise<NextResponse>,
  opts: Options = {}
): Promise<NextResponse> {
  const key = request.headers.get(HEADER);
  if (!key || !KEY_RE.test(key)) return create();

  const tid = await tenantId();
  const c = await claim(tid, key, scope);
  if (c.status === 'done') return opts.replay ? opts.replay(c.resultId) : NextResponse.json({ id: c.resultId, replayed: true }, { status: 200 });
  if (c.status === 'busy') {
    return NextResponse.json({ error: 'Ya se está guardando. Espera unos segundos y vuelve a intentar.' }, { status: 409 });
  }

  let res: NextResponse;
  try {
    res = await create();
  } catch (error) {
    await prisma.idempotencyKey.deleteMany({ where: { tenantId: tid, key } }).catch(() => {});
    throw error;
  }
  if (res.status === 200 || res.status === 201) {
    const body = (await res.clone().json().catch(() => null)) as Record<string, unknown> | null;
    const id = body ? (opts.idOf ? opts.idOf(body) : typeof body.id === 'string' ? body.id : undefined) : undefined;
    if (id) {
      await prisma.idempotencyKey.update({ where: { tenantId_key: { tenantId: tid, key } }, data: { resultId: id.slice(0, 200) } }).catch(() => {});
      return res;
    }
  }
  // No se creo (validacion, permiso, error): la llave queda libre para reintentar
  await prisma.idempotencyKey.deleteMany({ where: { tenantId: tid, key, resultId: null } }).catch(() => {});
  return res;
}

