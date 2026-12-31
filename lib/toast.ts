import { toast as base } from 'sonner';
import { friendlyError } from '@/lib/friendly-error';

// Igual que `toast` de sonner, pero los errores tecnicos salen en palabras claras.
// Usa: import { toast } from '@/lib/toast';

/** Se dispara con cada aviso de exito (la palomita del boton Guardar lo escucha). */
export const TOAST_SUCCESS_EVENT = 'tf:toast-success';

const error: typeof base.error = (message, data) => base.error(typeof message === 'string' ? friendlyError(message) : message, data);

const success: typeof base.success = (message, data) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TOAST_SUCCESS_EVENT));
  return base.success(message, data);
};

export const toast: typeof base = Object.assign(((...args: Parameters<typeof base>) => base(...args)) as typeof base, base, { error, success });
