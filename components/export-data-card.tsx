'use client';

import { Download, FileSpreadsheet } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const FILES = [
  { tipo: 'clientes', label: 'Clientes' },
  { tipo: 'ventas', label: 'Ventas y cotizaciones' },
  { tipo: 'abonos', label: 'Abonos (planes de pago)' },
];

/** Descargar los datos de la agencia (CSV que abre Excel). */
export function ExportDataCard() {
  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center gap-2">
        <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
        <h2 className="text-xl font-semibold">Descargar mis datos</h2>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">Tu información es tuya. Descárgala cuando quieras en archivos que se abren en Excel o Google Sheets.</p>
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
