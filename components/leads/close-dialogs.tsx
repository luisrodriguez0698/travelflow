'use client';

import { useEffect, useState } from 'react';
import { Loader2, PartyPopper, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
// En celular se abre como panel desde abajo (no se corta ni esconde el boton)
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { cn } from '@/lib/utils';
import { LOST_REASONS, type LeadListItem, type LostReason } from '@/lib/lead-rules';

/** Marcar como perdido: el motivo es obligatorio (para saber por que no se cierra) */
export function LostDialog({
  lead,
  onClose,
  onConfirm,
}: {
  lead: LeadListItem | null;
  onClose: () => void;
  onConfirm: (reason: LostReason, note: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<LostReason | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (lead) {
      setReason(null);
      setNote('');
    }
  }, [lead]);

  const confirm = async () => {
    if (!reason) return;
    setSaving(true);
    try {
      await onConfirm(reason, note);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Por qué no compró?</DialogTitle>
          <DialogDescription>{lead?.fullName}. Con el motivo sabrás en qué mejorar; puedes reabrirlo cuando quieras.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(LOST_REASONS) as LostReason[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setReason(k)}
              className={cn('rounded-lg border px-3 py-2.5 text-left text-sm transition-colors', reason === k ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/60')}
            >
              {LOST_REASONS[k].label}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lost-note">Detalle (opcional)</Label>
          <Input id="lost-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: encontró un paquete $3,000 más barato" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={confirm} disabled={!reason || saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Marcar como perdido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pasar a Vendido: lo ideal es registrar la venta (asi cuenta en metas, comisiones y reportes) */
export function WonDialog({
  lead,
  canSell,
  onClose,
  onRegisterSale,
  onMarkOnly,
}: {
  lead: LeadListItem | null;
  canSell: boolean;
  onClose: () => void;
  onRegisterSale: () => Promise<void>;
  onMarkOnly: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<'sale' | 'mark' | null>(null);
  const run = async (kind: 'sale' | 'mark', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const hasQuote = (lead?.quotes ?? 0) > 0;

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PartyPopper className="h-5 w-5 text-emerald-500" /> ¡Se cerró la venta!
          </DialogTitle>
          <DialogDescription>
            {hasQuote
              ? 'Si ya tiene cotización, conviértela en venta desde la cotización: el prospecto pasará a Vendido solo.'
              : 'Registra la venta para que cuente en metas, comisiones y reportes. El prospecto pasará a Vendido solo.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {canSell && (
            <Button className="w-full justify-start" variant="gradient" onClick={() => run('sale', onRegisterSale)} disabled={!!busy}>
              {busy === 'sale' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShoppingCart className="mr-2 h-4 w-4" />}
              Registrar la venta
            </Button>
          )}
          <Button className="w-full justify-start" variant="outline" onClick={() => run('mark', onMarkOnly)} disabled={!!busy}>
            {busy === 'mark' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Solo marcar como vendido
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
