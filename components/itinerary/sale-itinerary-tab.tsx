'use client';

import { useState } from 'react';
import { ClipboardPaste, Copy, Download, Library, Loader2, MapPinned, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { emptyItinerary, isItineraryEmpty, itineraryToText, sanitizeItinerary, type Itinerary } from '@/lib/itinerary';
import { ItineraryView } from './itinerary-view';
import { ItineraryEditor, PasteItineraryDialog } from './itinerary-editor';
import { ItineraryLibraryDialog } from './itinerary-templates';
import { serviceAgenda, type AgendaItem } from '@/lib/service-agenda';

// Pestaña "Itinerario" del detalle de la venta: se ve como lo vera el cliente,
// se edita en un dialogo y se descarga en PDF (aparte del estado de cuenta).

export interface ItinerarySale {
  id: string;
  itinerary?: unknown;
  departureDate?: string | null;
  returnDate?: string | null;
  destination?: { name: string } | null;
  client: { fullName: string };
  /** Servicios con fechas: agenda de cada dia y "Armar desde los servicios" */
  items?: AgendaItem[];
  passengers?: { name: string; type: string; isHolder?: boolean }[];
  tenant?: { name?: string; phone?: string | null; email?: string | null; address?: string | null; logo?: string | null; policies?: string | null } | null;
}

export function SaleItineraryTab({ sale, canEdit, onSaved }: { sale: ItinerarySale; canEdit: boolean; onSaved: (itinerary: Itinerary | null) => void }) {
  const itinerary = sanitizeItinerary(sale.itinerary);
  const [editing, setEditing] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pickingTpl, setPickingTpl] = useState(false);
  const [draft, setDraft] = useState<Itinerary | null>(itinerary);
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const save = async (next: Itinerary | null) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${sale.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itinerary: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error);
      onSaved(sanitizeItinerary(next));
      setEditing(false);
      toast.success('Itinerario guardado');
    } catch (error) {
      toast.error((error as Error)?.message || 'No se pudo guardar el itinerario');
    } finally {
      setSaving(false);
    }
  };

  const openEditor = () => {
    // Sin itinerario: arranca con el dia 1 listo para escribir
    setDraft(itinerary ?? { ...emptyItinerary(), days: [{ title: '', description: '' }] });
    setEditing(true);
  };

  const downloadPdf = async () => {
    if (!itinerary) return;
    setPdfBusy(true);
    try {
      const { generateItineraryPdf } = await import('@/lib/generate-itinerary-pdf');
      await generateItineraryPdf({
        id: sale.id,
        itinerary,
        clientName: sale.client.fullName,
        destination: sale.destination?.name,
        departureDate: sale.departureDate,
        returnDate: sale.returnDate,
        passengers: sale.passengers,
        tenant: sale.tenant,
        agenda: serviceAgenda(sale.items ?? [], sale.departureDate),
      });
      toast.success('PDF del itinerario descargado');
    } catch {
      toast.error('No se pudo generar el PDF');
    } finally {
      setPdfBusy(false);
    }
  };

  const copyText = async () => {
    if (!itinerary) return;
    try {
      await navigator.clipboard.writeText(itineraryToText(itinerary, { destination: sale.destination?.name }));
      toast.success('Itinerario copiado', { description: 'Pégalo en WhatsApp o en un correo.' });
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  return (
    <>
      {!itinerary ? (
        <div className="relative overflow-hidden rounded-3xl border bg-card p-8 text-center sm:p-12">
          <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-blue-500/10 blur-3xl" />
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-500/30">
            <MapPinned className="h-7 w-7" />
          </div>
          <p className="relative mt-4 text-lg font-bold">Esta venta aún no tiene itinerario</p>
          <p className="relative mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Agrega el día por día, qué incluye y qué no. Tu cliente lo verá en su link y podrás descargarlo en PDF.
          </p>
          {canEdit && (
            <div className="relative mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="gradient" onClick={() => setPasting(true)}>
                <ClipboardPaste className="mr-2 h-4 w-4" />
                Pegar itinerario
              </Button>
              <Button variant="outline" onClick={() => setPickingTpl(true)}>
                <Library className="mr-2 h-4 w-4" />
                Usar uno guardado
              </Button>
              <Button variant="outline" onClick={openEditor}>
                <Plus className="mr-2 h-4 w-4" />
                Escribirlo día por día
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => void copyText()}>
              <Copy className="mr-2 h-4 w-4" />
              Copiar texto
            </Button>
            <Button variant="outline" size="sm" onClick={() => void downloadPdf()} disabled={pdfBusy}>
              {pdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              PDF del itinerario
            </Button>
            {canEdit && (
              <Button size="sm" variant="gradient" onClick={openEditor}>
                <Pencil className="mr-2 h-4 w-4" />
                Editar
              </Button>
            )}
          </div>
          <ItineraryView
            itinerary={itinerary}
            departureDate={sale.departureDate}
            returnDate={sale.returnDate}
            destination={sale.destination?.name}
            agencyPolicies={sale.tenant?.policies}
            agenda={serviceAgenda(sale.items ?? [], sale.departureDate)}
          />
        </div>
      )}

      {/* Editar */}
      <Dialog open={editing} onOpenChange={(o) => !saving && setEditing(o)}>
        {/* Escritorio: encabezado y botones fijos, solo el contenido hace scroll (con aire abajo) */}
        <DialogContent className="sm:max-w-3xl md:flex md:flex-col md:gap-0 md:overflow-hidden md:p-0">
          <DialogHeader className="md:px-6 md:pb-4 md:pr-12 md:pt-6">
            <DialogTitle className="flex items-center gap-2">
              <MapPinned className="h-5 w-5 text-blue-500" />
              Itinerario del viaje
            </DialogTitle>
            <DialogDescription>Tu cliente lo verá en su link. Los cambios solo aplican a esta venta.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 md:mt-0 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain md:px-6 md:pb-8 md:pt-1">
            <ItineraryEditor
              value={draft}
              onChange={setDraft}
              departureDate={sale.departureDate}
              returnDate={sale.returnDate}
              services={sale.items}
              destination={sale.destination?.name}
              hasAgencyPolicies={!!sale.tenant?.policies}
              compact
            />
          </div>
          <div className="sticky bottom-0 -mx-4 -mb-6 mt-6 flex flex-col-reverse gap-2 border-t bg-card/95 px-4 pb-6 pt-3 backdrop-blur sm:flex-row sm:justify-end md:static md:m-0 md:rounded-b-lg md:bg-card md:px-6 md:py-4">
            <Button variant="outline" onClick={() => setEditing(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button variant="gradient" onClick={() => void save(draft)} disabled={saving || (isItineraryEmpty(draft) && !itinerary)}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar itinerario
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Pegar directo desde el estado vacio: se abre el editor ya con lo pegado para revisarlo */}
      <PasteItineraryDialog
        open={pasting}
        onOpenChange={setPasting}
        hasCurrent={false}
        onApply={(next) => {
          setDraft(next);
          setEditing(true);
        }}
      />
      <ItineraryLibraryDialog
        open={pickingTpl}
        onOpenChange={setPickingTpl}
        onApply={(next) => {
          setDraft(next);
          setEditing(true);
        }}
      />
    </>
  );
}
