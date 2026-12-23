'use client';

import { useTheme } from 'next-themes';
import { CircleAlert, CircleCheck, CircleX, Info, Loader2 } from 'lucide-react';
import { Toaster as Sonner } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner> & {
  /** La pantalla tiene la barra fija de arriba: los avisos salen justo debajo para que se vean */
  belowHeader?: boolean;
};

/**
 * Avisos de toda la app (toast). Tarjeta con acento de color por tipo, icono en
 * circulo y sombra suave; el estilo vive en globals.css (.niix-toast).
 * En celular salen debajo de la barra de arriba (respetando la zona de la hora).
 */
const Toaster = ({ belowHeader = false, ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme();
  // Barra de arriba: 56px en celular, 64px en computadora (+ zona de la hora en iPhone instalado)
  const mobileTop = belowHeader ? 'calc(env(safe-area-inset-top, 0px) + 64px)' : 'calc(env(safe-area-inset-top, 0px) + 12px)';
  const desktopTop = belowHeader ? 76 : 20;

  return (
    <Sonner
      theme={(resolvedTheme as ToasterProps['theme']) ?? 'light'}
      position="top-right"
      offset={{ top: desktopTop, right: 20 }}
      mobileOffset={{ top: mobileTop, left: 12, right: 12 }}
      visibleToasts={3}
      duration={4500}
      closeButton
      gap={10}
      className="toaster group"
      icons={{
        success: <CircleCheck className="h-[18px] w-[18px]" strokeWidth={2.25} />,
        error: <CircleX className="h-[18px] w-[18px]" strokeWidth={2.25} />,
        warning: <CircleAlert className="h-[18px] w-[18px]" strokeWidth={2.25} />,
        info: <Info className="h-[18px] w-[18px]" strokeWidth={2.25} />,
        loading: <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={2.25} />,
      }}
      toastOptions={{
        classNames: {
          toast: 'niix-toast',
          title: 'niix-toast-title',
          description: 'niix-toast-description',
          icon: 'niix-toast-icon',
          actionButton: 'niix-toast-action',
          cancelButton: 'niix-toast-cancel',
          closeButton: 'niix-toast-close',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
