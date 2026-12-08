import { toast as base } from 'sonner';
import { friendlyError } from '@/lib/friendly-error';

// Igual que `toast` de sonner, pero los errores tecnicos salen en palabras claras.
// Usa: import { toast } from '@/lib/toast';

const error: typeof base.error = (message, data) => base.error(typeof message === 'string' ? friendlyError(message) : message, data);

export const toast: typeof base = Object.assign(((...args: Parameters<typeof base>) => base(...args)) as typeof base, base, { error });
