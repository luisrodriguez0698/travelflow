'use client';

import { useState } from 'react';
import { Download, Loader2, ShieldCheck, UserX } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Derechos ARCO: entregar al cliente una copia de sus datos o borrarlos. */
export function ClientPrivacyCard({ clientId, clientName, onErased }: { clientId: string; clientName: string; onErased: () => void }) {
  const can = useCan();
  const [downloading, setDownloading] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [erasing, setErasing] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/privacy`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return toast.error(data.error || 'No se pudieron descargar los datos');
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'datos-cliente.json';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setDownloading(false);
    }
  };

  const erase = async () => {
    setErasing(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/privacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmName: confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudieron borrar los datos');
      toast.success('Datos personales borrados');
      setOpen(false);
      onErased();
    } finally {
      setErasing(false);
    }
  };

  const matches = norm(confirm) === norm(clientName);

  return (
    <Card className="space-y-3 p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ShieldCheck className="h-5 w-5 text-emerald-500" /> Privacidad del cliente (ARCO)
        </h2>
        <p className="text-sm text-muted-foreground">
          Si el cliente te pide sus datos, descárgalos y envíaselos. Si pide que los borres, se eliminan su nombre, contacto e identificaciones; las
          ventas y pagos se quedan para tu contabilidad, pero sin datos que lo identifiquen.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={download} disabled={downloading}>
          {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          Descargar sus datos
        </Button>
        {can('clientes', 'delete') && (
          <Button variant="outline" className="text-red-600 hover:bg-red-500/10 hover:text-red-700" onClick={() => setOpen(true)}>
            <UserX className="mr-2 h-4 w-4" /> Borrar datos personales
          </Button>
        )}
      </div>

      <ResponsiveDialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setConfirm(''); }}>
        <ResponsiveDialogContent className="sm:max-w-md">
          <ResponsiveDialogHeader className="text-left">
            <ResponsiveDialogTitle>Borrar datos de {clientName}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Se borran nombre, teléfono, correo, INE, CURP, pasaporte y fecha de nacimiento, también en sus prospectos y rifas. Esto no se puede
              deshacer. Te recomendamos descargar sus datos antes.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="space-y-1.5">
            <Label>Escribe el nombre del cliente para confirmar</Label>
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={clientName} autoComplete="off" />
          </div>
          <ResponsiveDialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={erasing}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={erase} disabled={!matches || erasing}>
              {erasing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Borrar para siempre
            </Button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </Card>
  );
}
