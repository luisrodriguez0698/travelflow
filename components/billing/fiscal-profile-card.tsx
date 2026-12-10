'use client';

import { useEffect, useState } from 'react';
import { FileText, Loader2, Pencil, Receipt } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { CFDI_USES, RFC_REGEX, TAX_REGIMES, satLabel } from '@/lib/sat';

interface Profile {
  rfc: string;
  legalName: string;
  taxRegime: string;
  zipCode: string;
  cfdiUse: string;
  email: string;
}

const EMPTY: Profile = { rfc: '', legalName: '', taxRegime: '', zipCode: '', cfdiUse: 'G03', email: '' };

/** Datos para que la plataforma le facture (CFDI) a la agencia. */
export function FiscalProfileCard({ canEdit = true }: { canEdit?: boolean }) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Profile>(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/billing/fiscal', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { profile: undefined }))
      .then((d) => setProfile(d.profile))
      .catch(() => setProfile(undefined));
  }, []);

  if (profile === undefined) return null;

  const open = () => {
    setForm(profile ?? EMPTY);
    setEditing(true);
  };

  const rfcOk = RFC_REGEX.test(form.rfc.trim().toUpperCase());

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/billing/fiscal', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      setProfile(data.profile);
      setEditing(false);
      toast.success('Datos de facturación guardados. Tus próximos pagos se facturarán con ellos.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Receipt className="h-5 w-5 text-primary" /> Datos de facturación
          </h2>
          <p className="text-sm text-muted-foreground">Si necesitas factura (CFDI) de tu plan, agrega tus datos tal como aparecen en tu constancia de situación fiscal.</p>
        </div>
        {canEdit && !editing && (
          <Button size="sm" variant="outline" onClick={open}>
            <Pencil className="mr-1.5 h-3.5 w-3.5" /> {profile ? 'Editar' : 'Agregar mis datos'}
          </Button>
        )}
      </div>

      {editing ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>RFC</Label>
              <Input value={form.rfc} onChange={(e) => setForm({ ...form, rfc: e.target.value.toUpperCase() })} placeholder="ABC123456XY9" maxLength={13} autoComplete="off" />
              {form.rfc && !rfcOk && <p className="text-xs text-amber-600">Revisa el RFC: 12 caracteres (empresa) o 13 (persona física).</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Código postal fiscal</Label>
              <Input value={form.zipCode} onChange={(e) => setForm({ ...form, zipCode: e.target.value.replace(/\D/g, '').slice(0, 5) })} placeholder="29000" inputMode="numeric" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Razón social o nombre</Label>
              <Input value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} placeholder="VIAJES ENTRE NUBES" />
              <p className="text-xs text-muted-foreground">Sin «S.A. de C.V.» ni el régimen societario, como lo pide el CFDI 4.0.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Régimen fiscal</Label>
              <Select value={form.taxRegime} onValueChange={(v) => setForm({ ...form, taxRegime: v })}>
                <SelectTrigger>
                  <SelectValue placeholder="Elige tu régimen" />
                </SelectTrigger>
                <SelectContent>
                  {TAX_REGIMES.map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Uso del CFDI</Label>
              <Select value={form.cfdiUse} onValueChange={(v) => setForm({ ...form, cfdiUse: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CFDI_USES.map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Correo para recibir la factura</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="facturas@miagencia.com" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving || !rfcOk || !form.taxRegime || form.zipCode.length !== 5 || !form.legalName.trim() || !form.email.trim()}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </div>
        </div>
      ) : profile ? (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">RFC</dt>
            <dd className="font-mono font-medium">{profile.rfc}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Razón social</dt>
            <dd className="font-medium">{profile.legalName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Régimen</dt>
            <dd>{satLabel(TAX_REGIMES, profile.taxRegime)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Uso del CFDI · C.P.</dt>
            <dd>
              {satLabel(CFDI_USES, profile.cfdiUse)} · {profile.zipCode}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Se envía a</dt>
            <dd>{profile.email}</dd>
          </div>
        </dl>
      ) : (
        <p className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <FileText className="h-4 w-4 shrink-0" /> Sin datos de facturación: tus pagos llevan recibo simple. Agrégalos para recibir factura.
        </p>
      )}
    </Card>
  );
}
