'use client';

import { useRef } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { logoFileError } from '@/lib/logo-upload';
import { addPendingFile, discardPending } from '@/lib/pending-files';
import { cn } from '@/lib/utils';
import { ZoomButton } from '@/components/ui/zoomable';

interface LogoFieldProps {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  hint?: string;
  /** Subiendo el logo (pasa cuando el formulario guarda). */
  busy?: boolean;
}

/** Elegir / cambiar / quitar un logo: se ve al momento y se sube al guardar el formulario. */
export function LogoField({ value, onChange, disabled, hint, busy }: LogoFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploading = !!busy;

  // Solo vista previa: el formulario lo sube al guardar (resolvePendingLogo)
  const onFile = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    const invalid = logoFileError(file);
    if (invalid) return void toast.error(invalid);
    discardPending(value);
    onChange(addPendingFile(file));
  };

  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || uploading}
        className={cn(
          'relative flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] [background-size:16px_16px] transition-colors hover:border-primary dark:bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)]',
          value ? 'border-transparent' : 'border-muted-foreground/30'
        )}
        aria-label={value ? 'Cambiar logo' : 'Subir logo'}
      >
        {uploading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="Logo" className="h-full w-full object-contain p-1.5" />
        ) : (
          <ImagePlus className="h-6 w-6 text-muted-foreground" />
        )}
      </button>
      {value && !uploading && <ZoomButton src={value} name="Logo" className="bottom-1 right-1 h-6 w-6" />}
      </div>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={disabled || uploading}>
            {value ? 'Cambiar' : 'Subir logo'}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-red-600 hover:text-red-700"
              onClick={() => {
                discardPending(value);
                onChange('');
              }}
              disabled={disabled || uploading}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              Quitar
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{hint ?? 'PNG con fondo transparente se ve mejor.'}</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
    </div>
  );
}
