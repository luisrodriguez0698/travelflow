'use client';

import { useEffect, useRef, useState } from 'react';
import { Globe, GlobeLock, Loader2, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PackageImageUpload } from '@/components/package-image-upload';
import { LockChip } from '@/components/billing/upgrade-notice';
import { usePlan } from '@/hooks/use-plan';
import { toast } from '@/lib/toast';
import { checkRequired } from '@/lib/required-fields';

// Alta / edicion de un hotel del catalogo. El mismo formulario se usa en
// Catalogo → Hoteles y, con el boton "+", dentro de ventas y cotizaciones.

export interface CatalogHotel {
  id: string;
  name: string;
  destinationId: string;
  destination: { id: string; name: string };
  stars: number;
  diamonds: number;
  plan: string;
  roomType: string;
  checkIn: string;
  checkOut: string;
  checkInNote: string | null;
  checkOutNote: string | null;
  idRequirement: string | null;
  includes: string[];
  notIncludes: string[];
  images: string[];
  webDescription: string | null;
  packagePrice: number | null;
  packageCurrency: string | null;
  showInWeb: boolean;
}

const defaultForm = {
  name: '',
  destinationId: '',
  stars: 0,
  diamonds: 0,
  plan: '',
  roomType: '',
  checkIn: '',
  checkOut: '',
  checkInNote: '',
  checkOutNote: '',
  idRequirement: '',
  includes: [] as string[],
  notIncludes: [] as string[],
  images: [] as string[],
  webDescription: '',
  packagePrice: '' as string | number,
  packageCurrency: 'MXN',
  showInWeb: true,
};

const fromHotel = (hotel: CatalogHotel): typeof defaultForm => ({
  name: hotel.name,
  destinationId: hotel.destinationId,
  stars: hotel.stars,
  diamonds: hotel.diamonds,
  plan: hotel.plan,
  roomType: hotel.roomType,
  checkIn: hotel.checkIn,
  checkOut: hotel.checkOut,
  checkInNote: hotel.checkInNote || '',
  checkOutNote: hotel.checkOutNote || '',
  idRequirement: hotel.idRequirement || '',
  includes: [...hotel.includes],
  notIncludes: [...hotel.notIncludes],
  images: [...hotel.images],
  webDescription: hotel.webDescription || '',
  packagePrice: hotel.packagePrice ?? '',
  packageCurrency: hotel.packageCurrency || 'MXN',
  showInWeb: hotel.showInWeb ?? true,
});

export function HotelFormDialog({
  open,
  onOpenChange,
  destinations,
  editing = null,
  defaultDestinationId = '',
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: { id: string; name: string }[];
  /** Con esto el dialogo edita; sin esto, crea. */
  editing?: CatalogHotel | null;
  /** Destino ya elegido al crear (p. ej. el de la habitacion que se esta capturando). */
  defaultDestinationId?: string;
  onSaved: (hotel: CatalogHotel) => void;
}) {
  // Mostrar en la web: solo con "Página web" en el plan
  const webOn = usePlan().hasFeature('web');
  const [formData, setFormData] = useState({ ...defaultForm });
  const [saving, setSaving] = useState(false);
  const [showWebConfirm, setShowWebConfirm] = useState(false);
  const [newInclude, setNewInclude] = useState('');
  const [newNotInclude, setNewNotInclude] = useState('');
  // Imagenes originales al abrir (para borrar de Cloudflare las que se suban y no se guarden)
  const originalImagesRef = useRef<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setFormData(editing ? fromHotel(editing) : { ...defaultForm, destinationId: defaultDestinationId });
    originalImagesRef.current = editing ? [...editing.images] : [];
    setNewInclude('');
    setNewNotInclude('');
  }, [open, editing, defaultDestinationId]);

  /** Cierra limpiando imagenes huerfanas de Cloudflare */
  const close = async () => {
    if (saving) return;
    const orphaned = formData.images.filter((img) => !originalImagesRef.current.includes(img));
    onOpenChange(false);
    if (orphaned.length === 0) return;
    toast.info(`Limpiando ${orphaned.length} imagen(es) no guardada(s)...`);
    await Promise.allSettled(
      orphaned.map((url) =>
        fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        }),
      ),
    );
    toast.success('Imágenes eliminadas de Cloudflare');
  };

  const addInclude = () => {
    const val = newInclude.trim();
    if (!val) return;
    setFormData({ ...formData, includes: [...formData.includes, val] });
    setNewInclude('');
  };
  const removeInclude = (index: number) => setFormData({ ...formData, includes: formData.includes.filter((_, i) => i !== index) });
  const addNotInclude = () => {
    const val = newNotInclude.trim();
    if (!val) return;
    setFormData({ ...formData, notIncludes: [...formData.notIncludes, val] });
    setNewNotInclude('');
  };
  const removeNotInclude = (index: number) => setFormData({ ...formData, notIncludes: formData.notIncludes.filter((_, i) => i !== index) });

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!formData.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    if (!formData.destinationId) {
      toast.error('El destino es requerido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/hotels/${editing.id}` : '/api/hotels', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name.trim(),
          destinationId: formData.destinationId,
          stars: formData.stars,
          diamonds: formData.diamonds,
          plan: formData.plan.trim(),
          roomType: formData.roomType.trim(),
          checkIn: formData.checkIn.trim(),
          checkOut: formData.checkOut.trim(),
          checkInNote: formData.checkInNote.trim() || null,
          checkOutNote: formData.checkOutNote.trim() || null,
          idRequirement: formData.idRequirement.trim() || null,
          includes: formData.includes,
          notIncludes: formData.notIncludes,
          images: formData.images,
          webDescription: formData.webDescription || null,
          packagePrice: formData.packagePrice !== '' ? Number(formData.packagePrice) : null,
          packageCurrency: formData.packageCurrency,
          showInWeb: formData.showInWeb,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Error al guardar');
        return;
      }
      toast.success(editing ? 'Hotel actualizado' : 'Hotel creado');
      // Ya guardadas: que cerrar no las borre
      originalImagesRef.current = [...formData.images];
      onSaved(data as CatalogHotel);
      onOpenChange(false);
    } catch {
      toast.error('Error de conexión');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) void close();
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar Hotel' : 'Nuevo Hotel'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            {/* Basic Info */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Nombre del Hotel *</Label>
                <Input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="Ej: Grand Oasis Cancún" />
              </div>
              <div>
                <Label>Destino *</Label>
                <Select value={formData.destinationId || 'none'} onValueChange={(v) => setFormData({ ...formData, destinationId: v === 'none' ? '' : v })}>
                  <SelectTrigger data-empty={!formData.destinationId}>
                    <SelectValue placeholder="Seleccionar destino" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" disabled>
                      Seleccionar destino
                    </SelectItem>
                    {destinations.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Stars & Diamonds */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Estrellas</Label>
                <Select value={String(formData.stars)} onValueChange={(v) => setFormData({ ...formData, stars: parseInt(v) })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 0 ? 'Sin estrellas' : `${n} estrella${n > 1 ? 's' : ''}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Diamantes</Label>
                <Select value={String(formData.diamonds)} onValueChange={(v) => setFormData({ ...formData, diamonds: parseInt(v) })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 0 ? 'Sin diamantes' : `${n} diamante${n > 1 ? 's' : ''}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Plan & Room Type */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Plan</Label>
                <Input value={formData.plan} onChange={(e) => setFormData({ ...formData, plan: e.target.value })} placeholder="Ej: Todo Incluido" />
              </div>
              <div>
                <Label>Tipo de Habitación</Label>
                <Input value={formData.roomType} onChange={(e) => setFormData({ ...formData, roomType: e.target.value })} placeholder="Ej: Suite Junior" />
              </div>
            </div>

            {/* Check-in / Check-out */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Check-In</Label>
                <Input value={formData.checkIn} onChange={(e) => setFormData({ ...formData, checkIn: e.target.value })} placeholder="Ej: 16:00 HRS" />
              </div>
              <div>
                <Label>Check-Out</Label>
                <Input value={formData.checkOut} onChange={(e) => setFormData({ ...formData, checkOut: e.target.value })} placeholder="Ej: 13:00 HRS" />
              </div>
            </div>

            {/* Check-in / Check-out Notes */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Nota de Check-In</Label>
                <Textarea
                  value={formData.checkInNote}
                  onChange={(e) => setFormData({ ...formData, checkInNote: e.target.value })}
                  placeholder="Ej: Puede llegar desde la 1pm"
                  rows={2}
                />
              </div>
              <div>
                <Label>Nota de Check-Out</Label>
                <Textarea
                  value={formData.checkOutNote}
                  onChange={(e) => setFormData({ ...formData, checkOutNote: e.target.value })}
                  placeholder="Ej: Salida antes de las 12pm"
                  rows={2}
                />
              </div>
            </div>

            {/* ID Requirement */}
            <div>
              <Label>Requisito de Identificación</Label>
              <Textarea
                value={formData.idRequirement}
                onChange={(e) => setFormData({ ...formData, idRequirement: e.target.value })}
                placeholder="Ej: INE, PASAPORTE O LICENCIA DE CONDUCIR VIGENTE"
                rows={2}
              />
            </div>

            {/* Web Description */}
            <div>
              <Label>Descripción Web</Label>
              <Textarea
                value={formData.webDescription}
                onChange={(e) => setFormData({ ...formData, webDescription: e.target.value })}
                placeholder="Descripción que se mostrará en la landing page o cotización web..."
                rows={3}
              />
            </div>

            {/* Package Price */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Precio del Paquete</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formData.packagePrice}
                  onChange={(e) => setFormData({ ...formData, packagePrice: e.target.value })}
                  placeholder="Ej: 15000"
                />
              </div>
              <div>
                <Label>Moneda</Label>
                <Select value={formData.packageCurrency} onValueChange={(v) => setFormData({ ...formData, packageCurrency: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MXN">MXN — Peso Mexicano</SelectItem>
                    <SelectItem value="USD">USD — Dólar Americano</SelectItem>
                    <SelectItem value="EUR">EUR — Euro</SelectItem>
                    <SelectItem value="CAD">CAD — Dólar Canadiense</SelectItem>
                    <SelectItem value="GBP">GBP — Libra Esterlina</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Visibilidad Web */}
            <div className="border-t pt-4">
              <div className="flex items-center justify-between rounded-xl border border-dashed border-blue-200 bg-blue-50/50 px-4 py-3 dark:border-blue-800 dark:bg-blue-950/20">
                <div className="flex items-center gap-3">
                  {formData.showInWeb ? (
                    <Globe className="h-4 w-4 flex-shrink-0 text-blue-500" />
                  ) : (
                    <GlobeLock className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                  )}
                  <div>
                    <p className="text-sm font-semibold leading-tight">{formData.showInWeb ? 'Visible en la web' : 'Oculto en la web'}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formData.showInWeb ? 'Aparece en el buscador y sección de destinos de la landing' : 'No aparece en la landing ni en el cotizador web'}
                    </p>
                  </div>
                </div>
                {!webOn ? (
                  <LockChip feature="web" />
                ) : (
                  <Switch
                    checked={formData.showInWeb}
                    onCheckedChange={(checked) => {
                      if (!checked) setShowWebConfirm(true);
                      else setFormData({ ...formData, showInWeb: true });
                    }}
                  />
                )}
              </div>
            </div>

            {/* Includes */}
            <div>
              <Label>Incluye</Label>
              <div className="mt-1 space-y-2">
                {formData.includes.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="flex-1 rounded-md bg-green-50 px-3 py-1.5 text-sm text-green-700 dark:bg-green-900/20 dark:text-green-400">{item}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => removeInclude(index)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    value={newInclude}
                    onChange={(e) => setNewInclude(e.target.value)}
                    placeholder="Ej: Desayuno buffet"
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addInclude())}
                    className="flex-1"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addInclude}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Not Includes */}
            <div>
              <Label>No Incluye</Label>
              <div className="mt-1 space-y-2">
                {formData.notIncludes.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="flex-1 rounded-md bg-red-50 px-3 py-1.5 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-400">{item}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => removeNotInclude(index)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    value={newNotInclude}
                    onChange={(e) => setNewNotInclude(e.target.value)}
                    placeholder="Ej: Propinas"
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addNotInclude())}
                    className="flex-1"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addNotInclude}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Images */}
            <div>
              <Label>Imágenes (máx. 6)</Label>
              <div className="mt-1">
                <PackageImageUpload
                  images={formData.images}
                  folder="hotels"
                  onImagesChange={(imgs) => setFormData({ ...formData, images: imgs.slice(0, 6) })}
                />
                {formData.images.length >= 6 && <p className="mt-1 text-sm text-amber-600">Máximo de 6 imágenes alcanzado</p>}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => void close()} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? 'Guardar Cambios' : 'Crear Hotel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar ocultar en web */}
      <Dialog open={showWebConfirm} onOpenChange={setShowWebConfirm}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GlobeLock className="h-5 w-5 text-amber-500" />
              Ocultar de la web
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Este hotel dejará de aparecer en el buscador de destinos y en la sección de destinos de la landing page.
            <br />
            <br />
            <span className="font-medium text-foreground">¿Deseas continuar?</span>
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowWebConfirm(false)}>
              Cancelar
            </Button>
            <Button
              variant="default"
              className="bg-amber-500 text-white hover:bg-amber-600"
              onClick={() => {
                setFormData({ ...formData, showInWeb: false });
                setShowWebConfirm(false);
              }}
            >
              Sí, ocultar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
