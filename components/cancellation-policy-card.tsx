'use client';

import { useEffect, useState } from 'react';
import { SaveButton } from '@/components/ui/save-button';
import { CalendarX2, Loader2, Plus, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';
import { MAX_POLICY_TIERS, normalizePolicy, policyError, policyLines, type PolicyTier } from '@/lib/sale-changes';

interface Row {
  days: string;
  percent: string;
}

const toRows = (tiers: PolicyTier[]): Row[] => tiers.map((t) => ({ days: String(t.days), percent: String(t.percent) }));
const toTiers = (rows: Row[]): PolicyTier[] => rows.map((r) => ({ days: Number(r.days), percent: Number(r.percent) }));

/**
 * Politica de cancelacion: segun cuantos dias faltan para el viaje, que % del
 * total se retiene. Solo SUGIERE al cancelar; quien cancela decide.
 */
export function CancellationPolicyCard({ canEdit, onDirtyChange }: { canEdit: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // Lo ultimo guardado, para saber si hay cambios pendientes
  const [snapshot, setSnapshot] = useState('');
  const current = rows ? JSON.stringify({ enabled, rows }) : '';
  const dirty = !!rows && current !== snapshot;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    fetch('/api/settings/cancellation-policy')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { configured: boolean; tiers: PolicyTier[] }) => {
        setEnabled(d.configured);
        setRows(toRows(d.tiers));
        setSnapshot(JSON.stringify({ enabled: d.configured, rows: toRows(d.tiers) }));
      })
      .catch(() => toast.error('No se pudo cargar la política de cancelación'));
  }, []);

  if (!rows) {
    return (
      <Card className="flex justify-center p-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }

  const tiers = toTiers(rows);
  const error = enabled ? policyError(tiers) : null;
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    if (error) return toast.error(error);
    setSaving(true);
    try {
      const res = await fetch('/api/settings/cancellation-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tiers: enabled ? tiers : null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      setRows(toRows(data.tiers));
      setSnapshot(JSON.stringify({ enabled, rows: toRows(data.tiers) }));
      setSavedAt(Date.now());
      toast.success(enabled ? 'Política de cancelación guardada' : 'Política de cancelación desactivada');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex gap-3">
          <CalendarX2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <h3 className="font-semibold">Política de cancelación</h3>
            <p className="text-sm text-muted-foreground">
              Al cancelar una venta te sugiere cuánto retener según los días que faltan para el viaje. Tú siempre decides cuánto devolver.
            </p>
          </div>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit} aria-label="Usar política de cancelación" />
      </div>

      {enabled && (
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2 text-xs font-medium text-muted-foreground">
            <span>Si faltan al menos (días)</span>
            <span>Se retiene (% del total)</span>
            <span className="w-9" />
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input inputMode="numeric" value={r.days} onChange={(e) => set(i, { days: e.target.value.replace(/\D/g, '') })} disabled={!canEdit} />
              <Input inputMode="decimal" value={r.percent} onChange={(e) => set(i, { percent: e.target.value.replace(/[^\d.]/g, '') })} disabled={!canEdit} />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
                disabled={!canEdit || rows.length <= 1}
                aria-label="Quitar renglón"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {canEdit && rows.length < MAX_POLICY_TIERS && (
            <Button variant="outline" size="sm" onClick={() => setRows([...rows, { days: '', percent: '' }])}>
              <Plus className="mr-1 h-4 w-4" /> Agregar renglón
            </Button>
          )}

          {error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : (
            <ul className="space-y-0.5 rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
              {policyLines(normalizePolicy(tiers)).map((l) => (
                <li key={l}>• {l}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canEdit && (
        <div className="flex justify-end">
          <SaveButton onClick={save} saving={saving} savedAt={savedAt} disabled={Boolean(error) || !dirty}>
            Guardar política
          </SaveButton>
        </div>
      )}
    </Card>
  );
}
