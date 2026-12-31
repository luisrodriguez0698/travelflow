'use client';

import { useState, useEffect, useMemo, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ArrowLeft, Loader2, Save, LayoutTemplate, MapPinned } from 'lucide-react';
import { toast } from '@/lib/toast';
import { BookingItemsForm, BookingItemData } from '@/components/booking-items-form';
import { saleTotalFromItems } from '@/lib/booking-pricing';
import { templateItemsToFormItems } from '@/lib/package-template';
import { PageSkeleton } from '@/components/skeletons';
import { checkRequired } from '@/lib/required-fields';
import { ItineraryEditor } from '@/components/itinerary/itinerary-editor';
import { sanitizeItinerary, type Itinerary } from '@/lib/itinerary';
import { allItemsPriced, normalizePriceDisplay, type PriceDisplay } from '@/lib/price-breakdown';
import { PriceDisplayPicker } from '@/components/quotations/price-display-picker';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { changedKeys, diffById, sameValue } from '@/lib/dirty';
import { ITEM_DIFF_IGNORE } from '@/components/booking-items-form';
import { cn } from '@/lib/utils';

const EMPTY_TEMPLATE_FORM = { name: '', description: '', totalPrice: 0, notes: '', priceDisplay: 'TOTAL' as PriceDisplay };
const DISPLAY_LABEL: Record<string, string> = { TOTAL: 'Solo el total', ITEMS: 'Precio por servicio', BOTH: 'Por servicio y total' };

interface Season { id: string; name: string; color: string; }
interface Destination { id: string; name: string; description: string; season?: Season | null; }
interface Supplier { id: string; name: string; phone: string; serviceType: string; }

// /templates/new crea; /templates/<id> edita
export default function TemplateEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = use(props.params);
  const isNew = params.id === 'new';
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<BookingItemData[]>([]);
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  const [form, setForm] = useState<{ name: string; description: string; totalPrice: number; notes: string; priceDisplay: PriceDisplay }>({ ...EMPTY_TEMPLATE_FORM });
  // Como esta guardada (al editar): lo cambiado se marca en amarillo hasta guardar
  const [saved, setSaved] = useState<{ form: typeof form; items: BookingItemData[]; itinerary: Itinerary | null } | null>(null);
  const d = useDirty(saved?.form ?? null, form);
  const itemsDiff = useMemo(() => diffById(saved?.items ?? null, items, ITEM_DIFF_IGNORE), [saved, items]);
  const unsavedCount = saved ? d.count + itemsDiff.count + (sameValue(saved.itinerary, itinerary) ? 0 : 1) : 0;
  const pendingNew = isNew && (changedKeys({ ...EMPTY_TEMPLATE_FORM }, form).length > 0 || items.length > 0);
  const { dialog: unsavedDialog } = useUnsavedGuard((unsavedCount > 0 || pendingNew) && !saving);
  const mark = (k: keyof typeof form, before?: string) => <UnsavedMark show={d.is(k)} before={before ?? d.before(k)} />;

  useEffect(() => {
    Promise.all([
      fetch('/api/destinations').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/suppliers?all=true').then((r) => (r.ok ? r.json() : [])),
      isNew ? Promise.resolve(null) : fetch(`/api/templates/${params.id}`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([d, sup, template]) => {
        setDestinations(Array.isArray(d) ? d : []);
        setSuppliers(Array.isArray(sup) ? sup : []);
        if (!isNew) {
          if (!template) {
            toast.error('Plantilla no encontrada');
            router.push('/templates');
            return;
          }
          const loadedForm = {
            name: template.name,
            description: template.description || '',
            totalPrice: template.totalPrice || 0,
            notes: template.notes || '',
            priceDisplay: normalizePriceDisplay(template.priceDisplay),
          };
          // id solo en pantalla (para saber qué servicio cambió); no se guarda
          const loadedItems = templateItemsToFormItems(template.items || []).map((it, i) => ({ ...it, id: `tpl-${i}` }));
          const loadedItinerary = sanitizeItinerary(template.itinerary);
          setForm(loadedForm);
          setItems(loadedItems);
          setItinerary(loadedItinerary);
          setSaved({ form: loadedForm, items: loadedItems, itinerary: loadedItinerary });
        }
      })
      .catch(() => toast.error('Error al cargar datos'))
      .finally(() => setLoading(false));
  }, [isNew, params.id, router]);

  const netCost = items.reduce((sum, item) => sum + (item.cost || 0), 0);
  // Con precio de venta por servicio, el precio de la plantilla es la suma
  const servicesTotal = saleTotalFromItems(items);
  useEffect(() => {
    if (servicesTotal !== null) setForm((p) => (p.totalPrice === servicesTotal ? p : { ...p, totalPrice: servicesTotal }));
  }, [servicesTotal]);
  const profit = form.totalPrice - netCost;

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!form.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    if (form.priceDisplay !== 'TOTAL' && !allItemsPriced(items)) {
      toast.error('Falta el precio de algún servicio', { description: 'Ponle precio de venta a todos los servicios o elige "Solo total".' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(isNew ? '/api/templates' : `/api/templates/${params.id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, items: items.map(({ id: _id, ...rest }) => rest), itinerary }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(isNew ? 'Plantilla creada' : 'Plantilla actualizada');
      router.push('/templates');
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <PageSkeleton variant="form" />
    );
  }

  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/templates">
            <Button variant="ghost" size="icon"><ArrowLeft className="w-5 h-5" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">{isNew ? 'Nueva plantilla' : 'Editar plantilla'}</h1>
            <p className="text-xs text-muted-foreground">Sin cliente ni fechas: se definen al usarla en una venta o cotización</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <UnsavedCount count={unsavedCount} />
          <Button onClick={handleSave} disabled={saving} variant="gradient">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            {isNew ? 'Crear plantilla' : 'Guardar cambios'}
          </Button>
        </div>
      </div>
      {unsavedDialog}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-6 items-start">
        <div className="space-y-5">
          <Card className="p-5 space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Datos de la plantilla</p>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Nombre *{mark('name')}</Label>
              <Input
                className={dirtyRing(d.is('name'))}
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ej: Cancún 4 noches todo incluido + vuelo"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Descripción{mark('description')}</Label>
              <Textarea
                className={dirtyRing(d.is('description'))}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Para identificarla rápido (opcional)"
                rows={2}
              />
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Precio sugerido</p>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">Precio de venta ($){mark('totalPrice')}</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.totalPrice || ''}
                  onChange={(e) => setForm((p) => ({ ...p, totalPrice: parseFloat(e.target.value) || 0 }))}
                  readOnly={servicesTotal !== null}
                  className={cn('text-lg font-semibold', servicesTotal !== null && 'bg-muted/60 cursor-not-allowed', dirtyRing(d.is('totalPrice')))}
                  placeholder="0"
                />
                {servicesTotal !== null && (
                  <p className="text-xs text-muted-foreground">Suma del precio de venta de cada servicio</p>
                )}
              </div>
              {netCost > 0 && form.totalPrice > 0 && (
                <div className="space-y-2">
                  <Label>Ganancia</Label>
                  <div className={`flex items-center h-11 px-3 rounded-lg border font-semibold text-lg ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                    ${profit.toLocaleString('es-MX')}
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">¿Cómo ve el precio tu cliente?{mark('priceDisplay', DISPLAY_LABEL[saved?.form.priceDisplay ?? ''])}</Label>
              <PriceDisplayPicker value={form.priceDisplay} onChange={(v) => setForm((p) => ({ ...p, priceDisplay: v }))} itemsReady={allItemsPriced(items)} />
              <p className="text-xs text-muted-foreground">Se aplica al usarla en una cotización (en ventas siempre se ve el total).</p>
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Notas{mark('notes')}</Label>
              <Textarea
                className={dirtyRing(d.is('notes'))}
                value={form.notes}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Se copian a la venta o cotización"
                rows={3}
              />
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <MapPinned className="h-4 w-4 text-cyan-500" /> Itinerario
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Se copia a la venta al usar la plantilla; ahí puedes ajustarlo solo para ese viaje.</p>
            </div>
            <ItineraryEditor value={itinerary} onChange={setItinerary} />
          </Card>
        </div>

        <div className="lg:sticky lg:top-20">
          <Card className="overflow-hidden border-2 border-blue-100 dark:border-blue-900/50">
            <div className="p-4 border-b bg-gradient-to-br from-blue-50 to-cyan-50 dark:from-blue-950/30 dark:to-cyan-950/30">
              <div className="flex items-center gap-2 mb-1">
                <LayoutTemplate className="w-5 h-5 text-blue-500" />
                <h2 className="font-semibold text-sm">Servicios de la plantilla</h2>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Pasajeros, fechas de tours y números de reservación se capturan al usarla
              </p>
            </div>
            <div className="p-4 lg:max-h-[calc(100vh-360px)] lg:overflow-y-auto">
              <BookingItemsForm
                items={items}
                onChange={setItems}
                destinations={destinations}
                suppliers={suppliers}
                originalItems={saved?.items ?? null}
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
