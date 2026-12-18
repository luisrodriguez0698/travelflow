'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Loader2, Trash2 } from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { RemovalPreview } from '@/lib/sale-removal';

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });

/** Una venta de mas de esto rara vez es un error de captura: se sugiere Cancelar. */
const OLD_SALE_DAYS = 7;

/**
 * Eliminar = fue un error de captura (duplicada, cliente equivocado). Muestra
 * todo el dinero que se anula y como quedan las cuentas antes de confirmar.
 */
export function SaleDeleteDialog({
  saleId,
  clientName,
  onOpenChange,
  onDeleted,
}: {
  saleId: string | null;
  clientName?: string;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const [preview, setPreview] = useState<RemovalPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!saleId) return;
    setPreview(null);
    setError('');
    setConfirmed(false);
    setLoading(true);
    const ctrl = new AbortController();
    fetch(`/api/sales/${saleId}/removal`, { cache: 'no-store', signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'No se pudo revisar la venta');
        setPreview(body as RemovalPreview);
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message);
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [saleId]);

  const hasMoney = (preview?.movements.length ?? 0) > 0;
  const blocked = preview?.commissionPaid ?? false;
  const canDelete = Boolean(preview) && !blocked && (!hasMoney || confirmed) && !deleting;

  const remove = async () => {
    if (!saleId || !canDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/sales/${saleId}${hasMoney ? '?confirmMoney=1' : ''}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo eliminar la venta');
      toast.success(body.reversed ? `Venta eliminada y ${body.reversed} movimiento${body.reversed === 1 ? '' : 's'} anulado${body.reversed === 1 ? '' : 's'}` : 'Venta eliminada');
      onOpenChange(false);
      onDeleted();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ResponsiveDialog open={Boolean(saleId)} onOpenChange={(o) => !deleting && onOpenChange(o)}>
      <ResponsiveDialogContent className="sm:max-w-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <Trash2 className="h-5 w-5 text-red-600" /> ¿Eliminar venta{preview ? ` ${preview.folio}` : ''}?
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Solo para <b>errores de captura</b> (venta duplicada o cliente equivocado) de <b>{preview?.clientName ?? clientName ?? 'este cliente'}</b>. Si el
            cliente ya no viaja, usa <b>Cancelar venta</b>: ahí decides cuánto le devuelves.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="space-y-3 text-sm">
          {loading && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Revisando el dinero de la venta…
            </p>
          )}
          {error && <p className="text-red-600">{error}</p>}

          {preview && blocked && (
            <p className="flex gap-2 rounded-lg bg-red-500/10 p-3 text-red-700 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Esta venta ya tiene comisión pagada. Cancela ese pago de comisión primero o usa Cancelar venta.
            </p>
          )}

          {preview && !hasMoney && !blocked && <p className="text-muted-foreground">No tiene cobros ni pagos registrados: se elimina sin mover dinero.</p>}

          {preview && hasMoney && (
            <>
              <div className="rounded-lg border">
                <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Se anula este dinero
                </p>
                <ul className="max-h-48 divide-y overflow-y-auto">
                  {preview.movements.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2">
                      <span className="flex min-w-0 gap-2">
                        {m.type === 'INCOME' ? (
                          <ArrowDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        )}
                        <span className="min-w-0">
                          <span className="block truncate">{m.description}</span>
                          <span className="text-xs text-muted-foreground">
                            {fmtDay(m.date)} · {m.account}
                          </span>
                        </span>
                      </span>
                      <span className={cn('shrink-0 tabular-nums', m.type === 'INCOME' ? 'text-emerald-600' : 'text-red-600')}>
                        {m.type === 'INCOME' ? '+' : '−'}
                        {money(m.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border">
                <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Así quedan las cuentas</p>
                <ul className="divide-y">
                  {preview.accounts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="truncate">{a.name}</span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className={a.delta < 0 ? 'text-red-600' : 'text-emerald-600'}>
                          {a.delta < 0 ? '−' : '+'}
                          {money(Math.abs(a.delta))}
                        </span>
                        <span className={cn('block text-xs', a.balanceAfter < 0 ? 'font-medium text-red-600' : 'text-muted-foreground')}>
                          Saldo: {money(a.balanceAfter)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {preview.accounts.some((a) => a.balanceAfter < 0) && (
                <p className="flex gap-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Una cuenta quedaría en negativo: ese dinero ya se usó. Revisa que de verdad sea un error de captura.
                </p>
              )}
              {preview.ageDays > OLD_SALE_DAYS && (
                <p className="flex gap-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Esta venta tiene {preview.ageDays} días. Si el cliente sí existió y canceló, usa{' '}
                  <Link href={`/sales/${saleId}`} className="font-medium underline">
                    Cancelar venta
                  </Link>{' '}
                  para dejar registro de la devolución.
                </p>
              )}

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
                <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-0.5" />
                <span>
                  Fue un error de captura: anula estos {preview.movements.length} movimientos y regresa los saldos como si la venta nunca hubiera existido.
                </span>
              </label>
            </>
          )}
        </div>

        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={deleting}>
            No eliminar
          </Button>
          <Button variant="destructive" onClick={remove} disabled={!canDelete}>
            {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {hasMoney ? 'Eliminar y anular el dinero' : 'Eliminar'}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
