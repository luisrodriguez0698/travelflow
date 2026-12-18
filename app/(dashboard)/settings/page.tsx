'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
} from '@/components/ui/responsive-dialog';
import {
  Building2,
  Save,
  Loader2,
  Upload,
  X,
  Image as ImageIcon,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import Image from 'next/image';
import { DangerZone } from '@/components/danger-zone';
import { CustomDomainCard } from '@/components/custom-domain-card';
import { MessageTemplatesCard } from '@/components/message-templates-card';
import { PiloInstructionsCard } from '@/components/pilo-instructions-card';
import { useCan } from '@/hooks/use-can';
import { PageSkeleton } from '@/components/skeletons';
import { PlanSummaryCard } from '@/components/billing/plan-summary-card';
import { ExportDataCard } from '@/components/export-data-card';
import { DigestSettingsCard } from '@/components/digest-settings-card';
import { CancellationPolicyCard } from '@/components/cancellation-policy-card';
import { SupportAccessCard } from '@/components/support-access-card';
import { checkRequired } from '@/lib/required-fields';

interface AgencySettings {
  id: string;
  name: string;
  logo: string | null;
  email: string;
  phone: string;
  address: string | null;
  policies: string | null;
  anniversaryDate?: string | null;
}

export default function SettingsPage() {
  const can = useCan();
  const { toast } = useToast();
  const [settings, setSettings] = useState<AgencySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    logo: '',
    email: '',
    phone: '',
    address: '',
    policies: '',
    anniversaryDate: '',
  });

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
        setFormData({
          name: data.name || '',
          logo: data.logo || '',
          email: data.email || '',
          phone: data.phone || '',
          address: data.address || '',
          policies: data.policies || '',
          anniversaryDate: data.anniversaryDate ? String(data.anniversaryDate).slice(0, 10) : '',
        });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo cargar la configuración',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!formData.name.trim()) {
      toast({
        title: 'Error',
        description: 'El nombre de la agencia es obligatorio',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!res.ok) throw new Error('Error saving');

      const data = await res.json();
      setSettings(data);

      toast({
        title: 'Éxito',
        description: 'Configuración guardada correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo guardar la configuración',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Error',
        description: 'Solo se permiten archivos de imagen',
        variant: 'destructive',
      });
      return;
    }

    // Validate file size (max 2MB)
    if (file.size > 2 * 1024 * 1024) {
      toast({
        title: 'Error',
        description: 'El archivo no puede exceder 2MB',
        variant: 'destructive',
      });
      return;
    }

    setUploading(true);
    try {
      // Get presigned URL
      const presignedRes = await fetch('/api/upload/presigned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          contentType: file.type,
          size: file.size,
          isPublic: true,
        }),
      });

      if (!presignedRes.ok) throw new Error((await presignedRes.json().catch(() => ({}))).error || 'No se pudo preparar la subida');

      const { uploadUrl, publicUrl } = await presignedRes.json();

      // Check if content-disposition is in signed headers
      const urlParams = new URLSearchParams(uploadUrl.split('?')[1]);
      const signedHeaders = urlParams.get('X-Amz-SignedHeaders') || '';
      const includesContentDisposition = signedHeaders.includes('content-disposition');

      // Upload to S3
      const uploadHeaders: Record<string, string> = {
        'Content-Type': file.type,
      };
      if (includesContentDisposition) {
        uploadHeaders['Content-Disposition'] = 'attachment';
      }

      const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: uploadHeaders,
        body: file,
      });

      if (!uploadRes.ok) throw new Error('Error uploading file');

      // Guardar URL pública completa (igual que imágenes de hoteles)
      setFormData((prev) => ({ ...prev, logo: publicUrl }));

      toast({
        title: 'Éxito',
        description: 'Logo subido correctamente. Guarda los cambios.',
      });
    } catch (error) {
      console.error('Upload error:', error);
      toast({
        title: 'Error',
        description: 'No se pudo subir el logo',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const [removingLogo, setRemovingLogo]     = useState(false);
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);

  const confirmRemoveLogo = async () => {
    setRemovingLogo(true);
    try {
      const path = formData.logo;

      // Borrar de Cloudflare R2 (acepta URL completa o path relativo)
      if (path) {
        const deleteRes = await fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: path }),
        });
        if (!deleteRes.ok) {
          const err = await deleteRes.json().catch(() => ({}));
          throw new Error(err.error ?? `HTTP ${deleteRes.status}`);
        }
      }

      // Actualizar DB
      const newForm = { ...formData, logo: '' };
      const saveRes = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newForm),
      });
      if (!saveRes.ok) throw new Error('Error al guardar en base de datos');

      setFormData(newForm);
      toast({ title: 'Logo eliminado correctamente' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido';
      toast({ title: 'Error al eliminar', description: msg, variant: 'destructive' });
    } finally {
      setRemovingLogo(false);
      setShowRemoveDialog(false);
    }
  };

  if (loading) {
    return (
      <PageSkeleton variant="form" />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">Configuración</h1>
        <p className="text-muted-foreground mt-1">
          Configura los datos de tu agencia
        </p>
      </div>

      {/* Plan de NIIX: cual tiene, cuanto paga, proximo pago y recibos */}
      <PlanSummaryCard />

      {/* Settings Form */}
      <Card data-tour="settings-agency" className="p-6">
        <div className="flex items-center gap-2 mb-6">
          <Building2 className="w-5 h-5 text-blue-500" />
          <h2 className="text-xl font-semibold">Datos de la Agencia</h2>
        </div>

        <div className="space-y-6">
          {/* Logo Upload */}
          <div className="space-y-2">
            <Label>Logo de la Agencia</Label>
            <div className="flex items-start gap-4">
              {/* Logo Preview */}
              <div className="w-32 h-32 border-2 border-dashed border-border rounded-lg flex items-center justify-center overflow-hidden bg-muted/50">
                {formData.logo ? (
                  <div className="relative w-full h-full">
                    <Image
                      src={
                        formData.logo.startsWith('http')
                          ? formData.logo
                          : `/api/files/${formData.logo}`
                      }
                      alt="Logo"
                      fill
                      className="object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                ) : (
                  <ImageIcon className="w-10 h-10 text-muted-foreground" />
                )}
              </div>

              {/* Upload Controls */}
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {!formData.logo && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    {uploading ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 mr-2" />
                    )}
                    Subir Logo
                  </Button>
                )}
                {formData.logo && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowRemoveDialog(true)}
                    disabled={removingLogo}
                    className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-4 h-4 mr-1" />
                    Quitar logo
                  </Button>
                )}
                {!formData.logo && (
                  <p className="text-xs text-muted-foreground">PNG, JPG o SVG. Máximo 2MB.</p>
                )}
              </div>
            </div>
          </div>

          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="name">Nombre de la Agencia *</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, name: e.target.value }))
              }
              placeholder="Nombre de tu agencia de viajes"
            />
          </div>

          {/* Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="email">Correo Electrónico</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="contacto@miagencia.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Teléfono</Label>
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, phone: e.target.value }))
                }
                placeholder="+52 555 123 4567"
              />
            </div>
          </div>

          {/* Address */}
          <div className="space-y-2">
            <Label htmlFor="address">Dirección</Label>
            <Textarea
              id="address"
              value={formData.address}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, address: e.target.value }))
              }
              placeholder="Calle, número, colonia, ciudad, estado, CP"
              rows={2}
            />
          </div>

          {/* Aniversario: sale en la Agenda de todo el equipo */}
          <div className="space-y-2">
            <Label htmlFor="anniversaryDate">🎉 Aniversario de la agencia</Label>
            <Input
              id="anniversaryDate"
              type="date"
              className="max-w-[12rem]"
              value={formData.anniversaryDate}
              onChange={(e) => setFormData((prev) => ({ ...prev, anniversaryDate: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">El día que abrieron. Aparece cada año en la Agenda.</p>
          </div>

          {/* Policies */}
          <div className="space-y-2">
            <Label htmlFor="policies">Políticas y Condiciones</Label>
            <Textarea
              id="policies"
              value={formData.policies}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, policies: e.target.value }))
              }
              placeholder="Escribe aquí las políticas de cancelación, condiciones de pago, términos del servicio, etc."
              rows={6}
            />
            <p className="text-xs text-muted-foreground">
              Este texto aparecerá al final de los PDFs de ventas y cotizaciones.
            </p>
          </div>

          {/* Info */}
          <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <p className="text-sm text-blue-700 dark:text-blue-300">
              <strong>Nota:</strong> Esta información aparecerá en los estados de cuenta y cotizaciones (PDF) que generes para tus clientes.
            </p>
          </div>

          {/* Save Button */}
          <div className="flex justify-end">
            {can('configuracion', 'edit') && (<Button
              onClick={handleSave}
              disabled={saving}
              variant="gradient"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              Guardar Cambios
            </Button>)}
          </div>
        </div>
      </Card>

      {/* Textos de los seguimientos por WhatsApp */}
      <MessageTemplatesCard canEdit={can('configuracion', 'edit')} />

      {/* Tono, politicas y preguntas frecuentes que Pilo IA usa al sugerir respuestas */}
      <PiloInstructionsCard canEdit={can('configuracion', 'edit')} />

      {/* Cuanto se retiene al cancelar segun los dias que faltan (solo sugiere) */}
      <CancellationPolicyCard canEdit={can('configuracion', 'edit')} />

      {/* Dominio propio: pagina web y links a clientes con la marca de la agencia */}
      <CustomDomainCard />

      {/* Resumen semanal/mensual por correo */}
      {can('configuracion', 'edit') && <DigestSettingsCard />}

      {/* Permiso para que soporte de NIIX vea la cuenta (solo lectura) */}
      {can('configuracion', 'edit') && <SupportAccessCard />}

      {/* Descargar clientes, ventas y abonos */}
      {can('configuracion', 'edit') && <ExportDataCard />}

      {/* Restablecer / eliminar agencia (solo propietario) */}
      <DangerZone />

      {/* ── Dialog confirmación eliminar logo ─────────────────────────── */}
      <Dialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/40 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <DialogTitle className="text-lg">Eliminar logo</DialogTitle>
            </div>
            <DialogDescription className="text-sm leading-relaxed">
              Esta acción eliminará el logo de forma permanente desde Cloudflare.
              <br />
              <span className="font-medium text-foreground">No se puede deshacer.</span>
            </DialogDescription>
          </DialogHeader>

          {/* Preview del logo actual */}
          {formData.logo && (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border">
              <div className="relative w-14 h-14 rounded-md overflow-hidden bg-white flex-shrink-0">
                <Image
                  src={formData.logo.startsWith('http') ? formData.logo : `/api/files/${formData.logo}`}
                  alt="Logo actual"
                  fill
                  className="object-contain p-1"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-0.5">Logo actual</p>
                <p className="text-sm truncate">{formData.logo.split('/').pop()}</p>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setShowRemoveDialog(false)}
              disabled={removingLogo}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={confirmRemoveLogo}
              disabled={removingLogo}
            >
              {removingLogo ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4 mr-2" />
              )}
              Eliminar logo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
