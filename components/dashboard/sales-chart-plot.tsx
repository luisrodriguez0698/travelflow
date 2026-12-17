'use client';

// Grafica de ventas por mes (recharts). Se carga aparte desde sales-chart.tsx.
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from 'recharts';
import { cn } from '@/lib/utils';
import { SERIES, compactMoney, margin, money, type MonthlySalesPoint } from './sales-chart-shared';

function ChartTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as MonthlySalesPoint;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2.5 text-popover-foreground shadow-lg text-xs min-w-[180px]">
      <p className="font-semibold text-sm mb-1.5 capitalize">{point.fullLabel}</p>
      {SERIES.map((s) => (
        <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </span>
          <span className="font-semibold tabular-nums">{money(point[s.key])}</span>
        </div>
      ))}
      {point.lastYear !== undefined && (
        <div className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="w-2.5 border-t-2 border-dashed border-muted-foreground" />
            Año pasado
          </span>
          <span className="font-semibold tabular-nums">
            {money(point.lastYear)}
            {point.lastYear > 0 && (
              <span className={cn('ml-1.5 text-[10px]', point.sales >= point.lastYear ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
                {point.sales >= point.lastYear ? '▲' : '▼'} {Math.abs(Math.round(((point.sales - point.lastYear) / point.lastYear) * 100))}%
              </span>
            )}
          </span>
        </div>
      )}
      <div className="mt-1.5 pt-1.5 border-t flex justify-between text-muted-foreground">
        <span>{point.count} venta{point.count !== 1 ? 's' : ''}</span>
        <span>Margen {margin(point).toFixed(1)}%</span>
      </div>
    </div>
  );
}

export function SalesChartPlot({ points, lastYearOn }: { points: MonthlySalesPoint[]; lastYearOn: boolean }) {
  const lastIndex = points.length - 1;

  // Etiqueta directa solo en el mes actual (no un numero en cada barra)
  const renderCurrentLabel = (props: any) => {
    const { x, y, width, value, index } = props;
    if (index !== lastIndex || !value) return null;
    return (
      <text
        x={x + width / 2}
        y={value >= 0 ? y - 6 : y + 14}
        textAnchor="middle"
        className="fill-muted-foreground"
        fontSize={11}
      >
        {compactMoney(value)}
      </text>
    );
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={points} barGap={2} barCategoryGap="28%" margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeOpacity={0.7} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
          tickMargin={8}
        />
        <YAxis
          tickFormatter={compactMoney}
          tickLine={false}
          axisLine={false}
          width={56}
          tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
        />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ fill: 'hsl(var(--muted))', opacity: 0.6, radius: 6 } as any}
        />
        {SERIES.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={28}>
            <LabelList dataKey={s.key} content={renderCurrentLabel} />
          </Bar>
        ))}
        {lastYearOn && (
          <Line
            type="monotone"
            dataKey="lastYear"
            name="Año pasado"
            stroke="hsl(var(--muted-foreground))"
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={{ r: 2.5, fill: 'hsl(var(--muted-foreground))', strokeWidth: 0 }}
            activeDot={{ r: 4 }}
            animationDuration={1200}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
