'use client';

import { Archive, Download, FileSpreadsheet } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const FILES = [
  { tipo: 'clientes', label: 'Clientes' },
  { tipo: 'ventas-y-cotizaciones', label: 'Ventas y cotizaciones' },
  { tipo: 'abonos', label: 'Abonos' },
  { tipo: 'proveedores', label: 'Proveedores' },
  { tipo: 'pagos-a-proveedores', label: 'Pagos a proveedores' },
  { tipo: 'movimientos-bancarios', label: 'Movimientos bancarios' },
  { tipo: 'prospectos', label: 'Prospectos' },
  { tipo: 'gastos-fijos', label: 'Gastos fijos' },
];

/** Descargar los datos de la agencia (CSV que abre Excel) o todo junto en un ZIP. */
export function ExportDataCard() {
  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center gap-2">
        <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
        <h2 className="text-xl font-semibold">Descargar mis datos</h2>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">Tu información es tuya. Descárgala cuando quieras en archivos que se abren en Excel o Google Sheets.</p>
      <div className="mb-4 flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:flex-row sm:items-center">
        <Archive className="hidden h-8 w-8 shrink-0 text-emerald-600 sm:block" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Respaldo completo</p>
          <p className="text-sm text-muted-foreground">Todo en un solo archivo .zip. Te recomendamos bajarlo una vez al mes y guardarlo en tu Drive.</p>
        </div>
        <Button asChild>
          <a href="/api/account/export?tipo=respaldo" download>
            <Download className="mr-1.5 h-4 w-4" /> Descargar respaldo
          </a>
        </Button>
      </div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">O solo una parte</p>
      <div className="flex flex-wrap gap-2">
        {FILES.map((f) => (
          <Button key={f.tipo} asChild variant="outline" size="sm">
            <a href={`/api/account/export?tipo=${f.tipo}`} download>
              <Download className="mr-1.5 h-4 w-4" /> {f.label}
            </a>
          </Button>
        ))}
      </div>
    </Card>
  );
}
