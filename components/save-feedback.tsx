'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { TOAST_SUCCESS_EVENT } from '@/lib/toast';
import { recordOwnChange } from '@/hooks/use-live-list';

// Respuesta visual al guardar, sin tocar cada pantalla:
//  1. El boton que se presiono (Guardar, Crear, Registrar...) muestra una palomita
//     verde un instante cuando llega el aviso de exito.
//  2. Los cambios propios (venta, cotizacion, cliente) se anotan para que, al volver
//     a la lista, esa fila se ilumine (ver useLiveList).

const SAVE_WORDS = /^(guardar|crear|registrar|actualizar|confirmar|aplicar|agregar|añadir|enviar|convertir|duplicar|publicar)/i;
const WINDOW_MS = 15_000;

function isSaveButton(btn: HTMLButtonElement) {
  const text = (btn.textContent ?? '').trim();
  return SAVE_WORDS.test(text) || (btn.type === 'submit' && text.length > 0);
}

export function SaveFeedbackHost() {
  const { data: session } = useSession();
  const myId = (session?.user as { id?: string } | undefined)?.id;

  useEffect(() => {
    let last: { btn: HTMLButtonElement; at: number } | null = null;

    const remember = (btn: HTMLButtonElement | null | undefined) => {
      if (btn && isSaveButton(btn)) last = { btn, at: Date.now() };
    };
    const onClick = (e: MouseEvent) => remember((e.target as HTMLElement | null)?.closest('button'));
    // Enter dentro de un formulario: cuenta su boton de enviar
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      remember((e.submitter as HTMLButtonElement | null) ?? form.querySelector<HTMLButtonElement>('button[type="submit"]'));
    };

    const onSuccess = () => {
      if (!last || Date.now() - last.at > WINDOW_MS) return;
      const { btn } = last;
      last = null;
      // Si la ventana ya se cerro, el aviso es suficiente
      if (!btn.isConnected || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const restore = getComputedStyle(btn).position === 'static';
      if (restore) btn.style.position = 'relative';
      btn.classList.remove('tf-saved');
      void btn.offsetWidth; // reinicia la animacion si se guarda dos veces seguidas
      btn.classList.add('tf-saved');
      setTimeout(() => {
        btn.classList.remove('tf-saved');
        if (restore) btn.style.position = '';
      }, 1300);
    };

    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    window.addEventListener(TOAST_SUCCESS_EVENT, onSuccess);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      window.removeEventListener(TOAST_SUCCESS_EVENT, onSuccess);
    };
  }, []);

  useRealtimeEvent<{ entity: string; id: string; action: string; actorId: string }>('data-changed', (e) => {
    if (e?.id && e.actorId && e.actorId === myId && e.action !== 'DELETE') recordOwnChange(e.entity, e.id);
  });

  return null;
}
