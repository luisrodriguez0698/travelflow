import { DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { createS3Client, getBucketConfig } from './aws-config';
import { prisma } from './prisma';
import { MB, storageLimitMb } from './plans';

// Espacio que ocupa cada agencia en el almacenamiento (todo vive en tenants/<id>/).
// Al subir se suma el tamaño del archivo; una vez al dia se recalcula de verdad
// (asi tambien cuentan los archivos borrados).

const s3 = createS3Client();
const { bucketName, privateBucketName } = getBucketConfig();
// Archivos normales y privados (chat): los dos cuentan en el espacio de la agencia
const buckets = [bucketName, privateBucketName].filter(Boolean);

/** Suma el tamaño real de todos los archivos de la agencia y lo guarda. */
export async function recomputeTenantStorage(tenantId: string): Promise<number> {
  let total = 0;
  for (const bucket of buckets) {
    let token: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `tenants/${tenantId}/`, ContinuationToken: token }));
      for (const obj of page.Contents ?? []) total += obj.Size ?? 0;
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
  await prisma.tenant.update({ where: { id: tenantId }, data: { storageBytes: total, storageCheckedAt: new Date() } });
  return total;
}

/** Recalcula las agencias que no se han revisado en 24 h (lo corre el programador interno). */
export async function recomputeStaleStorage(limit = 20): Promise<void> {
  if (!bucketName) return;
  const stale = await prisma.tenant.findMany({
    where: { OR: [{ storageCheckedAt: null }, { storageCheckedAt: { lt: new Date(Date.now() - 24 * 3600_000) } }] },
    select: { id: true },
    take: limit,
  });
  for (const t of stale) {
    try {
      await recomputeTenantStorage(t.id);
    } catch (error) {
      console.error('Storage usage failed for tenant', t.id, error);
    }
  }
}

export interface UploadCheck {
  ok: boolean;
  error?: string;
}

/** ¿Cabe este archivo en el plan de la agencia? */
export async function checkUploadAllowed(tenantId: string, size: number): Promise<UploadCheck> {
  let tenant;
  try {
    tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { storageBytes: true, subscription: { select: { extraStorageGb: true, plan: { select: { maxFileMb: true, maxStorageMb: true } } } } },
    });
  } catch (error) {
    // Columnas aun no creadas (falta prisma db push): no se frena la subida
    console.error('Upload limit check failed:', error);
    return { ok: true };
  }
  const plan = tenant?.subscription?.plan;
  if (!tenant || !plan) return { ok: true };
  if (plan.maxFileMb != null && size > plan.maxFileMb * MB) {
    return { ok: false, error: `El archivo pesa más de ${plan.maxFileMb} MB, el máximo de tu plan.` };
  }
  const maxMb = storageLimitMb({ plan, extraStorageGb: tenant.subscription?.extraStorageGb });
  if (maxMb != null && tenant.storageBytes + size > maxMb * MB) {
    const gb = maxMb >= 1024 ? `${(maxMb / 1024).toFixed(maxMb % 1024 ? 1 : 0)} GB` : `${maxMb} MB`;
    return { ok: false, error: `Tu agencia ya usó los ${gb} de espacio de su plan. Borra archivos que no uses, pide más espacio o cambia de plan.` };
  }
  return { ok: true };
}

export async function addTenantStorage(tenantId: string, size: number): Promise<void> {
  await prisma.tenant.update({ where: { id: tenantId }, data: { storageBytes: { increment: size } } });
}

/** Borra todos los archivos de una agencia (al eliminarla). Devuelve cuantos borro. */
export async function deleteTenantFiles(tenantId: string): Promise<number> {
  // Nunca un prefijo vacio o raro: solo tenants/<id>/
  if (!bucketName || !/^[A-Za-z0-9_-]{8,}$/.test(tenantId)) return 0;
  let deleted = 0;
  for (const bucket of buckets) {
    let token: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `tenants/${tenantId}/`, ContinuationToken: token }));
      const keys = (page.Contents ?? []).map((o) => o.Key).filter((k): k is string => Boolean(k));
      if (keys.length) {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
        deleted += keys.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
  return deleted;
}
