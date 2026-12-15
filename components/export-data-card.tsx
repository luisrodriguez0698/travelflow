'use client';

import Link from 'next/link';
import { Archive, Download, FileSpreadsheet, Lock, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { usePlan } from '@/hooks/use-plan';
import { BACKUP_PLAN_ITEM } from '@/lib/plans';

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

/** Descargar los datos de la agencia (CSV que abre Excel) o todo junto en un ZIP (segun el plan). */
export function ExportDataCard() {
  const { hasFeature, lockedBy } = usePlan();
  const backupOn = hasFeature(BACKUP_PLAN_ITEM);
  const upgradeTo = lockedBy(BACKUP_PLAN_ITEM);

  return (
    <Card className="p-6">
      <div className="mb-1 flex items-center gap-2">
        <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
        <h2 className="text-xl font-semibold">Descargar mis datos</h2>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">Tu información es tuya. Descárgala cuando quieras en archivos que se abren en Excel o Google Sheets.</p>
      {backupOn ? (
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
      ) : (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-dashed p-4 sm:flex-row sm:items-center">
          <Lock className="hidden h-7 w-7 shrink-0 text-muted-foreground sm:block" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Respaldo completo en un clic</p>
            <p className="text-sm text-muted-foreground">
              Todo en un solo .zip{upgradeTo ? <> · viene en el plan <b>{upgradeTo}</b></> : ' · disponible en planes superiores'}. Mientras, puedes bajar cada parte aquí abajo.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/mejorar?modulo=${BACKUP_PLAN_ITEM}`}>
              <Sparkles className="mr-1.5 h-4 w-4" /> Mejorar plan
            </Link>
          </Button>
        </div>
      )}
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{backupOn ? 'O solo una parte' : 'Descarga por partes'}</p>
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
