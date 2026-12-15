'use client';

import { useEffect, useState } from 'react';
import { MessageCircle, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { getWhatsAppMode } from '@/lib/whatsapp-open';

// Confirmar antes de mandar un WhatsApp: se ve (y se puede corregir) el mensaje y a quien va.
// Al confirmar se abre el link wa.me normal: WhatsAppLinkHandler decide si va a la Bandeja
// de NIIX, a WhatsApp Web o a la app, igual que cualquier otro boton del sistema.

function parseWa(href: string): { base: string; phone: string; text: string } | null {
  try {
    const url = new URL(href);
    const phone = url.pathname.replace(/\D/g, '');
    return { base: `${url.origin}${url.pathname}`, phone, text: url.searchParams.get('text') ?? '' };
  } catch {
    return null;
  }
}

const prettyPhone = (digits: string) => {
  const local = digits.startsWith('52') && digits.length === 12 ? digits.slice(2) : digits;
  return local.length === 10 ? `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : `+${digits}`;
};

const WHERE: Record<ReturnType<typeof getWhatsAppMode>, string> = {
  niix: 'Se abre su chat en la Bandeja de NIIX con el mensaje listo.',
  web: 'Se abre WhatsApp Web con el mensaje listo.',
  app: 'Se abre WhatsApp con el mensaje listo.',
};

export function WhatsAppConfirmDialog({
  href,
  title,
  subtitle,
  onOpenChange,
  onConfirm,
}: {
  /** Link wa.me con el texto; null = cerrado */
  href: string | null;
  title: string;
  subtitle?: string;
  onOpenChange: (open: boolean) => void;
  /** Se confirmo el envio (registrar seguimiento, palomear...) */
  onConfirm: () => void;
}) {
  const wa = href ? parseWa(href) : null;
  const [text, setText] = useState('');
  const [mode, setMode] = useState<ReturnType<typeof getWhatsAppMode>>('web');
  useEffect(() => {
    if (!href) return;
    setText(parseWa(href)?.text ?? '');
    setMode(getWhatsAppMode());
  }, [href]);

  const finalHref = wa ? `${wa.base}?text=${encodeURIComponent(text.trim())}` : '#';

  return (
    <ResponsiveDialog open={!!href} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md gap-0 overflow-hidden p-0">
        <div className="flex items-center gap-3 border-b bg-gradient-to-r from-emerald-500/10 to-teal-500/5 px-5 py-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm">
            <MessageCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <ResponsiveDialogTitle className="truncate text-base">{title}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="truncate text-xs">
              {[subtitle, wa?.phone ? prettyPhone(wa.phone) : null].filter(Boolean).join(' · ')}
            </ResponsiveDialogDescription>
          </div>
        </div>

        <div className="space-y-2 bg-[#efeae2] px-5 py-4 dark:bg-[#0b141a]">
          <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Pencil className="h-3 w-3" /> Revisa el mensaje; puedes corregirlo antes de enviarlo
          </p>
          <div className="ml-auto max-w-[95%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] p-1 shadow-sm dark:bg-[#005c4b]">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
              maxLength={4000}
              className="block w-full resize-none bg-transparent px-2.5 py-1.5 text-sm leading-relaxed text-[#111b21] outline-none dark:text-[#e9edef]"
              aria-label="Mensaje de WhatsApp"
            />
          </div>
        </div>

        <div className="space-y-3 px-5 py-4">
          <p className="text-xs text-muted-foreground">{WHERE[mode]} Al confirmar, la tarea queda como hecha.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button asChild className="gap-1.5 bg-emerald-500 text-white hover:bg-emerald-600" disabled={!text.trim()}>
              <a
                href={finalHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!text.trim()) {
                    e.preventDefault();
                    return;
                  }
                  onConfirm();
                  // Se cierra despues: el manejador global de links wa.me aun necesita este clic
                  setTimeout(() => onOpenChange(false), 0);
                }}
              >
                <MessageCircle className="h-4 w-4" /> Sí, enviar WhatsApp
              </a>
            </Button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
