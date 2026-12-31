'use client';

import { useState, useEffect } from 'react';
import { Button } from './ui/button';
import { Upload, X, ImageIcon, Trash2, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { Zoomable } from '@/components/ui/zoomable';
import { addPendingFile, discardPending, isPendingUrl, uploadPending } from '@/lib/pending-files';

const ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
const ACCEPTED_EXTENSIONS = '.jpg, .jpeg, .png, .webp, .gif';
const MAX_DIMENSION = 1920;
const COMPRESS_QUALITY = 0.82;
const MAX_FILE_SIZE_MB = 5;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

export function compressImage(file: File): Promise<{ blob: Blob; contentType: string }> {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/gif') {
      resolve({ blob: file, contentType: file.type });
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let { width, height } = img;

      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo crear el contexto del canvas'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // WebP comprime mejor que JPEG. Pero Safari (iPhone/iPad) no sabe generar WebP y
      // canvas.toBlob entrega PNG sin comprimir (pesa MAS que la foto original): en ese
      // caso se usa JPEG, que todos los navegadores generan bien.
      const encode = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, COMPRESS_QUALITY));
      void (async () => {
        let blob = await encode('image/webp');
        if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg');
        if (!blob) {
          reject(new Error('Error al comprimir la imagen'));
          return;
        }
        resolve({ blob, contentType: blob.type || 'image/jpeg' });
      })();
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('No se pudo cargar la imagen'));
    };

    img.src = objectUrl;
  });
}

interface PackageImageUploadProps {
  images: string[];
  onImagesChange: (images: string[]) => void;
  /** Carpeta dentro del tenant: 'hotels' | 'packages' | 'logos' | 'uploads' */
  folder?: string;
  /**
   * Imagenes ya guardadas (al editar). Quitar una de estas NO la borra: queda
   * "Se quitará al guardar" con Deshacer, y el formulario la borra al guardar.
   * Las nuevas se marcan "Nueva". Sin este dato (formulario nuevo) no se marca nada.
   */
  originalImages?: string[];
}

/** Comprime y sube una imagen a Cloudflare; devuelve su URL publica. */
export async function uploadImageFile(file: File, folder = 'uploads'): Promise<string> {
  const { blob, contentType } = await compressImage(file);
  const ext = contentType === 'image/webp' ? 'webp' : contentType === 'image/jpeg' ? 'jpg' : contentType === 'image/png' ? 'png' : (file.name.split('.').pop() ?? 'jpg');
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const compressed = new File([blob], `${baseName}.${ext}`, { type: contentType });

  const response = await fetch('/api/upload/presigned', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: compressed.name, contentType: compressed.type, size: compressed.size, folder }),
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'No se pudo preparar la subida');
  const { uploadUrl, publicUrl } = await response.json();

  const signedHeaders = new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders');
  const upload = await fetch(uploadUrl, {
    method: 'PUT',
    body: compressed,
    headers: { 'Content-Type': compressed.type, ...(signedHeaders?.includes('content-disposition') ? { 'Content-Disposition': 'attachment' } : {}) },
  });
  if (!upload.ok) throw new Error('No se pudo subir la imagen');
  return publicUrl as string;
}

/** Al guardar: sube las imagenes que solo tenian vista previa y devuelve la lista final. */
export const uploadPendingImages = (images: string[], folder = 'uploads') => uploadPending(images, (file) => uploadImageFile(file, folder));

/** Al cancelar: suelta las vistas previas (no se subio nada). */
export const discardPendingImages = (images: string[]) => images.forEach(discardPending);

/** URL que se puede mostrar (las rutas internas pasan por /api/files). */
const imageUrl = (path: string) => (path.startsWith('http://') || path.startsWith('https://') || isPendingUrl(path) ? path : `/api/files/${path}`);

/** Borra de Cloudflare una imagen que no quedo guardada en ningun lado (sin frenar nada si falla). */
export function deleteUploadedImage(url: string) {
  return fetch('/api/upload/delete', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  }).catch(() => undefined);
}

export function PackageImageUpload({ images, onImagesChange, folder = 'uploads', originalImages }: PackageImageUploadProps) {
  const [error, setError]                   = useState('');

  // Solo vista previa local: se suben a Cloudflare hasta presionar Guardar
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const invalidFiles = Array.from(files).filter((f) => !ACCEPTED_TYPES.includes(f.type));
    if (invalidFiles.length > 0) {
      setError(`Tipo de archivo no permitido: ${invalidFiles.map((f) => f.name).join(', ')}. Solo se aceptan: ${ACCEPTED_EXTENSIONS}`);
      e.target.value = '';
      return;
    }

    const oversizedFiles = Array.from(files).filter((f) => f.size > MAX_FILE_SIZE_BYTES);
    if (oversizedFiles.length > 0) {
      setError(`Las siguientes imágenes superan el límite de ${MAX_FILE_SIZE_MB} MB: ${oversizedFiles.map((f) => f.name).join(', ')}`);
      e.target.value = '';
      return;
    }

    setError('');
    onImagesChange([...images, ...Array.from(files).map(addPendingFile)]);
    e.target.value = '';
  };

  const tracking = originalImages !== undefined;
  const isSaved = (url: string) => !!originalImages?.includes(url);
  // Guardadas que se quitaron: se borran hasta guardar (se pueden recuperar)
  const removed = (originalImages ?? []).filter((url) => !images.includes(url));
  // Todas en grande, para pasar de una a otra
  const gallery = images.map((p, i) => ({ src: imageUrl(p), name: `Imagen ${i + 1}${isPendingUrl(p) ? ' (nueva, sin guardar)' : ''}` }));

  const removeImage = (index: number) => {
    const url = images[index];
    onImagesChange(images.filter((_, i) => i !== index));
    // Vista previa sin subir: solo se suelta (no hay nada en Cloudflare)
    if (isPendingUrl(url)) discardPending(url);
    else if (!isSaved(url)) void deleteUploadedImage(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="package-images" className="cursor-pointer w-fit">
          <Button type="button" variant="outline" asChild>
            <span>
              <Upload className="w-4 h-4 mr-2" />
              Seleccionar Imágenes
            </span>
          </Button>
          <input
            id="package-images"
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.gif"
            multiple
            className="hidden"
            onChange={handleFileSelect}
          />
        </label>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
          JPG, PNG, WEBP o GIF · Máx. 5 MB · Las ves al momento y se suben al guardar
        </p>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {images?.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {images.map((imagePath, index) => {
            const isNew = isPendingUrl(imagePath) || (tracking && !isSaved(imagePath));
            return (
              <div
                key={imagePath}
                className={cn('relative group aspect-video bg-muted rounded-lg overflow-hidden', isNew && 'ring-2 ring-amber-400 ring-offset-1 ring-offset-background')}
              >
                <Zoomable src={imageUrl(imagePath)} gallery={gallery} index={index} className="absolute inset-0 h-full w-full">
                  <ImageDisplay cloudPath={imagePath} alt={`Imagen ${index + 1}`} />
                </Zoomable>
                {isNew && (
                  <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-950 shadow-sm">
                    Nueva<span className="hidden sm:inline"> · sin guardar</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(index)}
                  aria-label="Quitar imagen"
                  title={isSaved(imagePath) ? 'Quitar (se borra al guardar)' : 'Quitar'}
                  className="absolute top-2 right-2 bg-red-500 text-white p-1.5 rounded-full shadow transition-opacity hover:bg-red-600 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Guardadas que se van a quitar: siguen existiendo hasta guardar */}
      {removed.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <Trash2 className="h-3.5 w-3.5" />
            Se quitará{removed.length === 1 ? '' : 'n'} al guardar ({removed.length})
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {removed.map((url) => (
              <div key={url} className="relative aspect-video overflow-hidden rounded-lg bg-muted">
                <Zoomable src={imageUrl(url)} name="Imagen que se quitará al guardar" className="h-full w-full opacity-40 grayscale" iconClassName="top-1.5 bottom-auto h-6 w-6">
                  <ImageDisplay cloudPath={url} alt="Imagen que se quitará" />
                </Zoomable>
                <button
                  type="button"
                  onClick={() => onImagesChange([...images, url])}
                  className="absolute inset-x-1 bottom-1 inline-flex items-center justify-center gap-1 rounded-md bg-background/95 px-1.5 py-1 text-[11px] font-semibold shadow hover:bg-background"
                >
                  <Undo2 className="h-3 w-3" />
                  Deshacer
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ImageDisplay({ cloudPath, alt }: { cloudPath: string; alt: string }) {
  const [imageUrl, setImageUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (cloudPath) {
      const isFullUrl = cloudPath.startsWith('http://') || cloudPath.startsWith('https://') || isPendingUrl(cloudPath);
      setImageUrl(isFullUrl ? cloudPath : `/api/files/${cloudPath}`);
      setLoading(false);
    }
  }, [cloudPath]);

  if (loading) {
    return (
      <Skeleton className="w-full h-full rounded-lg" />
    );
  }

  if (error || !imageUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-muted">
        <span className="text-muted-foreground text-sm">Error</span>
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={alt}
      className="absolute inset-0 w-full h-full object-cover"
      onError={() => setError(true)}
    />
  );
}
