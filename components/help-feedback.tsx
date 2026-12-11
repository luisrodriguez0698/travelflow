'use client';

import { useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PlaneMascot } from '@/components/plane-mascot';
import { toast } from '@/lib/toast';
import { HELP_FEEDBACK_EVENT, trackHelp, type HelpFeedbackRequest } from '@/lib/help-track';
import { cn } from '@/lib/utils';

/** "¿Te sirvió? 👍 👎" para el final de una ayuda. */
export function HelpVote({ helpKey, className }: { helpKey: string; className?: string }) {
  const [voted, setVoted] = useState(false);
  if (voted) return <p className={cn('text-xs text-muted-foreground', className)}>¡Gracias! 💙</p>;
  return (
    <div className={cn('flex items-center gap-1 text-xs text-muted-foreground', className)}>
      ¿Te sirvió?
      <button
        type="button"
        aria-label="Sí me sirvió"
        className="rounded-md px-1.5 py-0.5 text-base leading-none hover:bg-muted"
        onClick={() => {
          setVoted(true);
          trackHelp('feedback', helpKey, { helpful: true });
        }}
      >
        👍
      </button>
      <button
        type="button"
        aria-label="No me sirvió"
        className="rounded-md px-1.5 py-0.5 text-base leading-none hover:bg-muted"
        onClick={() => {
          setVoted(true);
          window.dispatchEvent(new CustomEvent<HelpFeedbackRequest>(HELP_FEEDBACK_EVENT, { detail: { key: helpKey, helpful: false } }));
        }}
      >
        👎
      </button>
    </div>
  );
}

/** Ventanita para escribir una duda. Se monta una vez en el layout. */
export function HelpFeedbackHost() {
  const [req, setReq] = useState<HelpFeedbackRequest | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setReq((e as CustomEvent<HelpFeedbackRequest>).detail);
      setText('');
    };
    window.addEventListener(HELP_FEEDBACK_EVENT, onOpen);
    return () => window.removeEventListener(HELP_FEEDBACK_EVENT, onOpen);
  }, []);

  const close = (sendVoteOnly: boolean) => {
    // Votó 👎 y cerró sin escribir: igual cuenta el voto
    if (sendVoteOnly && req?.helpful === false) trackHelp('feedback', req.key, { helpful: false });
    setReq(null);
  };

  const send = async () => {
    if (!req || !text.trim()) return;
    setSending(true);
    const ok = await trackHelp('feedback', req.key, { helpful: req.helpful, comment: text.trim() });
    setSending(false);
    if (!ok) {
      toast.error('No se pudo enviar. Inténtalo de nuevo en un momento.');
      return;
    }
    toast.success('¡Gracias! Tu duda le llegó a quien administra tu agencia.');
    setReq(null);
  };

  const negative = req?.helpful === false;
  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && close(true)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <PlaneMascot size={40} mood="wave" />
            <div className="text-left">
              <DialogTitle>{negative ? '¿Qué no quedó claro?' : 'Cuéntale a tu equipo'}</DialogTitle>
              <DialogDescription>
                {negative ? 'Cuéntanos qué te faltó. Le llega a quien administra tu equipo.' : 'Le llega a quien administra tu equipo. Para hablar con NIIX usa el chat de soporte.'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {req && req.key !== 'Duda general' && <p className="text-xs text-muted-foreground">Sobre: {req.key}</p>}
        <Textarea
          autoFocus
          rows={4}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={negative ? 'P. ej. no entendí de dónde sale la ganancia…' : 'P. ej. ¿cómo registro un pago en dólares?'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
          }}
        />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => close(true)} disabled={sending}>
            {negative ? 'Solo votar' : 'Cancelar'}
          </Button>
          <Button variant="gradient" onClick={send} disabled={sending || !text.trim()}>
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
