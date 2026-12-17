'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { BarChart3, Table2 } from 'lucide-react';
import { InfoHint } from '@/components/info-hint';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { RANGES, SERIES, compactMoney, margin, money, type MonthlySalesPoint } from './sales-chart-shared';

export type { MonthlySalesPoint };

// La libreria de graficas (la mas pesada de Inicio) se descarga aparte: la tarjeta,
// los totales y la tabla aparecen al instante
const SalesChartPlot = dynamic(() => import('./sales-chart-plot').then((m) => m.SalesChartPlot), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-lg bg-muted/50" />,
});


export function SalesChart({ data }: { data: MonthlySalesPoint[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(6);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const hasLastYear = data.some((p) => (p.lastYear ?? 0) > 0);
  const [showLastYear, setShowLastYear] = useState(true);
  const lastYearOn = hasLastYear && showLastYear;

  const points = data.slice(-range);
  const totals = points.reduce(
    (acc, p) => ({ sales: acc.sales + p.sales, profit: acc.profit + p.profit, count: acc.count + p.count }),
    { sales: 0, profit: 0, count: 0 }
  );
  const hasData = points.some((p) => p.sales !== 0 || p.profit !== 0);

  return (
    <Card className="p-5">
      {/* Header: titulo + controles en una sola fila */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-lg font-semibold">
            Ventas por mes
            <InfoHint title="Ventas por mes">
              <p>Tu tendencia: lo vendido y lo que ganaste cada mes. Sirve para ver temporadas altas y bajas y planear promociones.</p>
            </InfoHint>
          </h2>
          <p className="text-sm text-muted-foreground">Lo vendido y tu ganancia (precio de venta − costo neto)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasLastYear && (
            <button
              type="button"
              onClick={() => setShowLastYear(!showLastYear)}
              aria-pressed={showLastYear}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                showLastYear ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="w-3 border-t-2 border-dashed border-current" />
              Año pasado
            </button>
          )}
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Periodo">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors',
                  range === r ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {r} meses
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setView(view === 'chart' ? 'table' : 'chart')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            aria-label={view === 'chart' ? 'Ver como tabla' : 'Ver como gráfica'}
          >
            {view === 'chart' ? <Table2 className="w-3.5 h-3.5" /> : <BarChart3 className="w-3.5 h-3.5" />}
            {view === 'chart' ? 'Tabla' : 'Gráfica'}
          </button>
        </div>
      </div>

      {/* Leyenda con totales del periodo (el color identifica; el texto va en tinta normal) */}
      <div className="flex flex-wrap gap-x-6 gap-y-2 mb-4">
        {SERIES.map((s) => (
          <div key={s.key} className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: s.color }} />
            <div className="leading-tight">
              <p className="text-xs text-muted-foreground">{s.name}</p>
              <p className="text-base font-semibold tabular-nums">{money(totals[s.key])}</p>
            </div>
          </div>
        ))}
        <div className="leading-tight pl-5">
          <p className="text-xs text-muted-foreground">Ventas</p>
          <p className="text-base font-semibold tabular-nums">{totals.count}</p>
        </div>
      </div>

      {view === 'table' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground border-b">
                <th className="text-left font-medium py-2">Mes</th>
                <th className="text-right font-medium py-2">Ventas</th>
                <th className="text-right font-medium py-2">Vendido</th>
                <th className="text-right font-medium py-2">Ganancia</th>
                <th className="text-right font-medium py-2">Margen</th>
                {hasLastYear && <th className="text-right font-medium py-2">Año pasado</th>}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.month} className="border-b last:border-0">
                  <td className="py-2 capitalize">{p.fullLabel}</td>
                  <td className="py-2 text-right tabular-nums">{p.count}</td>
                  <td className="py-2 text-right tabular-nums">{money(p.sales)}</td>
                  <td className="py-2 text-right tabular-nums">{money(p.profit)}</td>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{margin(p).toFixed(1)}%</td>
                  {hasLastYear && <td className="py-2 text-right tabular-nums text-muted-foreground">{money(p.lastYear ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !hasData ? (
        <div className="h-[260px] flex flex-col items-center justify-center text-muted-foreground">
          <BarChart3 className="w-10 h-10 mb-2 opacity-30" />
          <p className="text-sm">Aún no hay ventas en este periodo</p>
        </div>
      ) : (
        <div
          className="h-[260px] -ml-2"
          role="img"
          aria-label={`Ventas de los últimos ${range} meses: ${money(totals.sales)} vendidos, ${money(totals.profit)} de ganancia.`}
        >
          <SalesChartPlot points={points} lastYearOn={lastYearOn} />
        </div>
      )}
    </Card>
  );
}
