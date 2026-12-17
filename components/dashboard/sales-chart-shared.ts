// Datos y formato de la grafica de ventas de Inicio (tarjeta y grafica).

export interface MonthlySalesPoint {
  /** "2026-10" */
  month: string;
  /** "oct" (eje) */
  label: string;
  /** "octubre 2026" (tooltip / tabla) */
  fullLabel: string;
  sales: number;
  profit: number;
  count: number;
  /** Vendido en el mismo mes del año anterior */
  lastYear?: number;
}

// Colores: slots 1 y 2 de la paleta categorica, validados en claro y oscuro (globals.css)
export const SERIES = [
  { key: 'sales', name: 'Vendido', color: 'var(--chart-series-1)' },
  { key: 'profit', name: 'Ganancia', color: 'var(--chart-series-2)' },
] as const;

export const RANGES = [6, 12] as const;

export const money = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);

export const compactMoney = (n: number) =>
  '$' + new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export const margin = (p: MonthlySalesPoint) => (p.sales > 0 ? (p.profit / p.sales) * 100 : 0);

