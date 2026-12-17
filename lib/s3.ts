import {
  CopyObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createS3Client, getBucketConfig } from "./aws-config";

const s3Client = createS3Client();
const { bucketName, privateBucketName } = getBucketConfig();

// ── Archivos privados (chat) ──────────────────────────────────────────────────
// Van en un bucket sin acceso publico: solo se abren con un enlace firmado que
// la app entrega despues de revisar el acceso. Se reconocen por su carpeta.
export const PRIVATE_CHAT_DIR = "chat-private";
export const hasPrivateBucket = () => Boolean(privateBucketName);
const isPrivateKey = (key: string) => /^tenants\/[^/]+\/chat-private\//.test(key);
const bucketFor = (key: string) => (isPrivateKey(key) && privateBucketName ? privateBucketName : bucketName);

// ── URL pública directa (R2 bucket público) ───────────────────────────────────
// Usa R2_PUBLIC_URL (ej: https://pub-xxx.r2.dev  o dominio personalizado)
export function getPublicFileUrl(cloudPath: string): string {
  const base = (process.env.R2_PUBLIC_URL ?? "").replace(/\/$/, "");
  return `${base}/${cloudPath}`;
}

// ── Presigned URL para subir (el caller construye el cloudPath) ───────────────
export async function generatePresignedUploadUrl(
  _fileName: string,
  contentType: string,
  cloudPath: string,
  contentLength?: number
): Promise<{ uploadUrl: string; cloud_storage_path: string; publicUrl: string }> {
  const command = new PutObjectCommand({
    Bucket: bucketFor(cloudPath),
    Key: cloudPath,
    ContentType: contentType,
    // Tamaño firmado: el bucket rechaza un archivo distinto (mas grande) al
    // declarado, asi nadie se salta el limite de su plan
    ...(contentLength ? { ContentLength: contentLength } : {}),
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: 3600,
    ...(contentLength ? { signableHeaders: new Set(['content-length']) } : {}),
  });
  return {
    uploadUrl,
    cloud_storage_path: cloudPath,
    publicUrl: getPublicFileUrl(cloudPath),
  };
}

// ── URL de acceso para archivos privados (dashboard interno) ──────────────────
// Para archivos públicos ya se usa getPublicFileUrl directamente.
export async function getFileUrl(
  cloud_storage_path: string,
  _isPublic: boolean = false
): Promise<string> {
  // Si ya es una URL completa (almacenada en la BD tras la migración), devolverla tal cual
  if (
    cloud_storage_path.startsWith("http://") ||
    cloud_storage_path.startsWith("https://")
  ) {
    return cloud_storage_path;
  }

  const command = new GetObjectCommand({
    Bucket: bucketFor(cloud_storage_path),
    Key: cloud_storage_path,
  });

  return await getSignedUrl(s3Client, command, { expiresIn: 3600 });
}

/**
 * Enlace temporal que DESCARGA el archivo (no lo abre en el navegador), con su
 * nombre original. El nombre se limpia para que no rompa el encabezado.
 */
export async function getDownloadUrl(cloud_storage_path: string, fileName: string): Promise<string> {
  if (cloud_storage_path.startsWith("http://") || cloud_storage_path.startsWith("https://")) {
    return cloud_storage_path;
  }
  const ascii = fileName.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "archivo";
  const command = new GetObjectCommand({
    Bucket: bucketFor(cloud_storage_path),
    Key: cloud_storage_path,
    ResponseContentDisposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName.slice(0, 120))}`,
  });
  return await getSignedUrl(s3Client, command, { expiresIn: 3600 });
}

/** Guarda bytes generados en el servidor (p. ej. un archivo que llego por WhatsApp). */
export async function putFile(key: string, body: Uint8Array, contentType: string): Promise<void> {
  await s3Client.send(new PutObjectCommand({ Bucket: bucketFor(key), Key: key, Body: body, ContentType: contentType }));
}

// ── Eliminar archivo ──────────────────────────────────────────────────────────
/** Copia un archivo dentro del almacenamiento (p. ej. al reenviar un adjunto del chat). */
export async function copyFile(fromKey: string, toKey: string): Promise<void> {
  const source = `${bucketFor(fromKey)}/${fromKey.split("/").map(encodeURIComponent).join("/")}`;
  await s3Client.send(new CopyObjectCommand({ Bucket: bucketFor(toKey), Key: toKey, CopySource: source }));
}

export async function deleteFile(cloud_storage_path: string): Promise<void> {
  // No hacer nada si es URL externa
  if (
    cloud_storage_path.startsWith("http://") ||
    cloud_storage_path.startsWith("https://")
  ) {
    return;
  }

  const command = new DeleteObjectCommand({
    Bucket: bucketFor(cloud_storage_path),
    Key: cloud_storage_path,
  });

  await s3Client.send(command);
}
