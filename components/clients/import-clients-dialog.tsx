'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import {
  IMPORT_BATCH,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  TEMPLATE_CSV,
  dateCell,
  decodeCsv,
  guessMapping,
  parseCsv,
  type ImportFieldKey,
} from '@/lib/client-import';

type Cell = string | number | boolean | Date | null;
type Step = 'pick' | 'map' | 'done';
interface Result {
  created: number;
  skipped: { line: number; reason: string }[];
}

const NONE = '-1';

/** Importar clientes desde Excel (.xlsx) o CSV: elegir archivo, acomodar columnas, importar. */
export function ImportClientsDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('pick');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Cell[][]>([]);
  const [mapping, setMapping] = useState<Record<ImportFieldKey, number> | null>(null);
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  const reset = () => {
    setStep('pick');
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping(null);
    setResult(null);
    setProgress(0);
  };

  const close = (v: boolean) => {
    if (importing) return;
    onOpenChange(v);
    if (!v) setTimeout(reset, 200);
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-clientes.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const readFile = async (file: File) => {
    setReading(true);
    try {
      let table: Cell[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import('read-excel-file');
        table = (await readXlsxFile(file)) as Cell[][];
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(decodeCsv(await file.arrayBuffer()));
      } else {
        toast.error('Usa un archivo de Excel (.xlsx) o CSV. Si es .xls antiguo, guárdalo como .xlsx.');
        return;
      }
      const clean = table.filter((r) => r.some((c) => c !== null && String(c).trim() !== ''));
      if (clean.length < 2) {
        toast.error('El archivo está vacío o solo tiene títulos.');
        return;
      }
      const [head, ...body] = clean;
      if (body.length > MAX_IMPORT_ROWS) {
        toast.error(`Máximo ${MAX_IMPORT_ROWS.toLocaleString('es-MX')} clientes por archivo. Divídelo en partes.`);
        return;
      }
      const hs = head.map((h, i) => String(h ?? '').trim() || `Columna ${i + 1}`);
      setHeaders(hs);
      setRows(body);
      setMapping(guessMapping(hs));
      setFileName(file.name);
      setStep('map');
    } catch (error) {
      console.error('Import read error:', error);
      toast.error('No se pudo leer el archivo. Revisa que no esté protegido con contraseña.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const cellText = (row: Cell[], key: ImportFieldKey): string => {
    const idx = mapping?.[key] ?? -1;
    if (idx < 0) return '';
    const v = row[idx];
    if (key === 'birthDate' || key === 'passportExpiresAt') return dateCell(v);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v ?? '').trim();
  };

  const runImport = async () => {
    if (!mapping || mapping.fullName < 0) {
      toast.error('Elige qué columna tiene el nombre.');
      return;
    }
    setImporting(true);
    const total: Result = { created: 0, skipped: [] };
    try {
      const prepared = rows.map((r, i) => {
        const out: Record<string, string | number> = { line: i + 2 };
        for (const f of IMPORT_FIELDS) out[f.key] = cellText(r, f.key).slice(0, f.key === 'fullName' || f.key === 'email' ? 150 : 40);
        return out;
      });
      for (let i = 0; i < prepared.length; i += IMPORT_BATCH) {
        const res = await fetch('/api/clients/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: prepared.slice(i, i + IMPORT_BATCH) }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'No se pudieron importar los clientes.');
        total.created += data.created ?? 0;
        total.skipped.push(...(data.skipped ?? []));
        setProgress(Math.min(100, Math.round(((i + IMPORT_BATCH) / prepared.length) * 100)));
      }
      setResult(total);
      setStep('done');
      if (total.created) onDone();
    } catch (error) {
      setResult(total);
      toast.error(error instanceof Error ? error.message : 'No se pudieron importar los clientes.');
      if (total.created) {
        setStep('done');
        onDone();
      }
    } finally {
      setImporting(false);
    }
  };

  const preview = rows.slice(0, 5);
  const shownFields = IMPORT_FIELDS.filter((f) => (mapping?.[f.key] ?? -1) >= 0);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Importar clientes</DialogTitle>
          <DialogDescription>
            {step === 'pick' && 'Sube tu lista de Excel o CSV. Los que ya tengas (mismo teléfono o correo) no se duplican.'}
            {step === 'map' && `${fileName} · ${rows.length.toLocaleString('es-MX')} filas. Revisa que cada dato venga de la columna correcta.`}
            {step === 'done' && 'Listo.'}
          </DialogDescription>
        </DialogHeader>

        {step === 'pick' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={reading}
              className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 bg-primary/5 px-4 py-10 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
            >
              {reading ? <Loader2 className="h-8 w-8 animate-spin text-primary" /> : <Upload className="h-8 w-8 text-primary" />}
              <span className="font-semibold">{reading ? 'Leyendo…' : 'Elegir archivo'}</span>
              <span className="text-xs text-muted-foreground">Excel (.xlsx) o CSV · hasta {MAX_IMPORT_ROWS.toLocaleString('es-MX')} clientes</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readFile(f);
              }}
            />
            <div className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3 text-sm sm:flex-row sm:items-center">
              <FileSpreadsheet className="hidden h-5 w-5 shrink-0 text-emerald-600 sm:block" />
              <p className="flex-1 text-muted-foreground">
                La primera fila debe tener los títulos (Nombre, Teléfono, Correo…). El único obligatorio es el <b className="text-foreground">nombre</b>.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                <Download className="mr-1.5 h-4 w-4" /> Plantilla
              </Button>
            </div>
          </div>
        )}

        {step === 'map' && mapping && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {IMPORT_FIELDS.map((f) => (
                <div key={f.key} className="flex items-center gap-2">
                  <span className="w-36 shrink-0 text-sm font-medium">
                    {f.label}
                    {f.required && <span className="text-red-500"> *</span>}
                  </span>
                  <Select value={String(mapping[f.key])} onValueChange={(v) => setMapping({ ...mapping, [f.key]: Number(v) })}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>— No importar —</SelectItem>
                      {headers.map((h, i) => (
                        <SelectItem key={i} value={String(i)}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            {shownFields.length > 0 && (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      {shownFields.map((f) => (
                        <th key={f.key} className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r, i) => (
                      <tr key={i} className="border-t">
                        {shownFields.map((f) => (
                          <td key={f.key} className="max-w-[12rem] truncate whitespace-nowrap px-3 py-1.5">
                            {cellText(r, f.key) || <span className="text-muted-foreground">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > preview.length && <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">…y {(rows.length - preview.length).toLocaleString('es-MX')} más</p>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Fechas como 15/03/1985 (día/mes/año). Teléfonos de 10 dígitos se toman como de México.</p>
            {importing && (
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        )}

        {step === 'done' && result && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-xl bg-emerald-500/10 p-4">
              <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold">
                  {result.created.toLocaleString('es-MX')} cliente{result.created === 1 ? '' : 's'} importado{result.created === 1 ? '' : 's'}
                </p>
                {result.skipped.length > 0 && <p className="text-sm text-muted-foreground">{result.skipped.length.toLocaleString('es-MX')} no se importaron (abajo te decimos por qué).</p>}
              </div>
            </div>
            {result.skipped.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-xl border text-sm">
                {result.skipped.slice(0, 300).map((s) => (
                  <div key={`${s.line}-${s.reason}`} className="flex gap-3 border-b px-3 py-1.5 last:border-0">
                    <span className="w-16 shrink-0 text-muted-foreground">Fila {s.line}</span>
                    <span>{s.reason}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {step === 'map' && (
            <>
              <Button variant="outline" onClick={reset} disabled={importing}>
                Otro archivo
              </Button>
              <Button variant="gradient" onClick={runImport} disabled={importing || !mapping || mapping.fullName < 0}>
                {importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                Importar {rows.length.toLocaleString('es-MX')} clientes
              </Button>
            </>
          )}
          {step === 'done' && <Button onClick={() => close(false)}>Cerrar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
