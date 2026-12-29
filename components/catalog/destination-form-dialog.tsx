'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { checkRequired } from '@/lib/required-fields';

// Alta / edicion de un destino del catalogo. El mismo formulario se usa en
// Catalogo → Destinos y, con el boton "+", dentro de ventas y cotizaciones.

export interface CatalogSeason {
  id: string;
  name: string;
  color: string;
}

export interface SavedDestination {
  id: string;
  name: string;
  description: string;
  seasonId: string | null;
  season: CatalogSeason | null;
}

export interface EditableDestination {
  id: string;
  name: string;
  description: string;
  seasonId: string | null;
}

// Temporadas: se cargan una vez por sesion de pantalla y se reutilizan
let seasonsCache: CatalogSeason[] | null = null;

export function DestinationFormDialog({
  open,
  onOpenChange,
  editing = null,
  initialName = '',
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Con esto el dialogo edita; sin esto, crea. */
  editing?: EditableDestination | null;
  /** Nombre ya escrito (p. ej. lo que se busco en el selector). */
  initialName?: string;
  onSaved: (destination: SavedDestination) => void;
}) {
  const [form, setForm] = useState({ name: '', description: '', seasonId: '' });
  const [seasons, setSeasons] = useState<CatalogSeason[]>(seasonsCache ?? []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(
      editing
        ? { name: editing.name, description: editing.description, seasonId: editing.seasonId || '' }
        : { name: initialName, description: '', seasonId: '' },
    );
    fetch('/api/seasons')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: CatalogSeason[]) => {
        seasonsCache = Array.isArray(rows) ? rows : [];
        setSeasons(seasonsCache);
      })
      .catch(() => {});
  }, [open, editing, initialName]);

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!form.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/destinations/${editing.id}` : '/api/destinations', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim(),
          seasonId: form.seasonId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Error al guardar');
        return;
      }
      toast.success(editing ? 'Destino actualizado' : 'Destino creado');
      onSaved(data as SavedDestination);
      onOpenChange(false);
    } catch {
      toast.error('Error de conexión');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar Destino' : 'Nuevo Destino'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Nombre del Destino *</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej: Cancún - Riviera Maya" autoFocus />
          </div>
          <div>
            <Label>Descripción</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Descripción del destino..."
              rows={3}
            />
          </div>
          <div>
            <Label>Temporada (opcional)</Label>
            <Select value={form.seasonId || 'none'} onValueChange={(v) => setForm({ ...form, seasonId: v === 'none' ? '' : v })}>
              <SelectTrigger>
                <SelectValue placeholder="Sin temporada" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sin temporada</SelectItem>
                {seasons.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editing ? 'Guardar Cambios' : 'Crear Destino'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
