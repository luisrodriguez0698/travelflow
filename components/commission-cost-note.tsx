import { AlertTriangle, Info } from 'lucide-react';

/**
 * Aviso junto a los costos de una venta: que pasa con la comision del agente
 * segun el costo neto y el precio de venta capturados.
 */
export function CommissionCostNote({ totalPrice, netCost }: { totalPrice: number; netCost: number }) {
  if (!(totalPrice > 0)) return null;

  // Sin ganancia: no lleva comision
  if (netCost > 0 && totalPrice - netCost <= 0.005) {
    return (
      <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <b>Venta sin ganancia:</b> no generará comisión para el agente, aunque se le pague sobre el total vendido. Si quieres darle comisión de todos modos,
          ajústala en <b>Comisiones → Por venta</b> con el lápiz de esta venta.
        </p>
      </div>
    );
  }

  // Sin costo capturado: todo cuenta como ganancia
  if (netCost <= 0) {
    return (
      <div className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <b className="text-foreground">Sin costo neto:</b> toda la venta cuenta como ganancia y sí generará comisión para el agente. Si es una venta a precio
          neto, captura el costo de cada servicio.
        </p>
      </div>
    );
  }

  return null;
}
