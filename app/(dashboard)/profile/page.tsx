'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SessionsCard } from '@/components/sessions-card';
import { signOut, useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { UserCircle, Mail, KeyRound, Loader2, Eye, EyeOff, Building2, Smartphone, Camera, ShieldCheck, Bell, CalendarDays, CalendarClock } from 'lucide-react';
import { SaveButton } from '@/components/ui/save-button';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { SectionNav, SectionStrip, useActiveSection, type SectionItem } from '@/components/settings/section-layout';
import { toast } from '@/lib/toast';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';
import { PageSkeleton } from '@/components/skeletons';
import { UserAvatar } from '@/components/user-avatar';
import { uploadAvatar } from '@/lib/avatar-upload';
import { InstallAppCard } from '@/components/install-app-card';
import { PushNotificationsToggle } from '@/components/push-notifications-toggle';
import { NotificationSoundToggle } from '@/components/notification-sound-toggle';
import { SeasonalToggle } from '@/components/seasonal';
import { NotificationPrefsCard } from '@/components/notification-prefs-card';
import { WhatsAppModeToggle } from '@/components/whatsapp-mode-toggle';
import { TwoFactorCard } from '@/components/two-factor-card';
import { CalendarFeedCard } from '@/components/calendar-feed-card';
import { checkRequired } from '@/lib/required-fields';

interface Profile {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  avatar: string | null;
  createdAt: string;
  roleName: string;
  tenantName: string;
}

type ProfileUpdate =
  | { type: 'info'; name: string; phone: string | null }
  | { type: 'email'; email: string; currentPassword: string }
  | { type: 'password'; currentPassword: string; newPassword: string };

function PasswordInput({
  id,
  value,
  onChange,
  disabled,
  placeholder = '••••••••',
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        autoComplete={autoComplete}
        className="pr-10"
      />
      <button
        type="button"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        onClick={() => setShow(!show)}
        tabIndex={-1}
        aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default function ProfilePage() {
  const { update: refreshSession } = useSession();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const [info, setInfo] = useState({ name: '', phone: '' });
  const [emailForm, setEmailForm] = useState({ email: '', currentPassword: '' });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [saving, setSaving] = useState<ProfileUpdate['type'] | null>(null);
  const [savedAt, setSavedAt] = useState<Partial<Record<ProfileUpdate['type'], number>>>({});

  const loadProfile = async () => {
    try {
      const res = await fetch('/api/profile');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setProfile(data);
      setInfo({ name: data.name || '', phone: data.phone || '' });
    } catch (err: any) {
      toast.error(err.message || 'Error al cargar tu perfil');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  // ─── Foto de perfil ───
  const avatarInput = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const saveAvatar = async (avatar: string | null) => {
    const res = await fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'avatar', avatar }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    setProfile((p) => (p ? { ...p, avatar } : p));
    await refreshSession(); // la barra superior muestra la foto nueva
  };

  const handleAvatarChange = async (file: File) => {
    setAvatarBusy(true);
    try {
      const url = await uploadAvatar(file);
      await saveAvatar(url);
      toast.success('Foto de perfil actualizada');
    } catch (err: any) {
      toast.error(err.message || 'No se pudo cambiar la foto');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    try {
      await saveAvatar(null);
      toast.success('Foto de perfil eliminada');
    } catch (err: any) {
      toast.error(err.message || 'No se pudo quitar la foto');
    } finally {
      setAvatarBusy(false);
    }
  };

  const save = async (payload: ProfileUpdate, successMessage: string) => {
    setSaving(payload.type);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(successMessage);
      setSavedAt((m) => ({ ...m, [payload.type]: Date.now() }));
      // Refresca nombre/correo en la sesion (navbar, menu de usuario)
      await refreshSession();
      await loadProfile();
      return true;
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar');
      return false;
    } finally {
      setSaving(null);
    }
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    if (!info.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    await save({ type: 'info', name: info.name, phone: info.phone || null }, 'Datos actualizados');
  };

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    const ok = await save(
      { type: 'email', email: emailForm.email, currentPassword: emailForm.currentPassword },
      'Correo actualizado. Úsalo la próxima vez que inicies sesión.'
    );
    if (ok) setEmailForm({ email: '', currentPassword: '' });
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    if (passwordForm.newPassword.length < PASSWORD_MIN_LENGTH) {
      toast.error(PASSWORD_MIN_MESSAGE);
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast.error('Las contraseñas no coinciden');
      return;
    }
    const ok = await save(
      {
        type: 'password',
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      },
      'Contraseña actualizada. Vuelve a entrar con la nueva.'
    );
    if (ok) {
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      // Cambiar la contraseña cierra todas las sesiones (tambien esta)
      setTimeout(() => signOut({ callbackUrl: '/login?changed=1' }), 1200);
    }
  };

  // ─── Pestañas y cambios sin guardar ───
  const tabs = useMemo<SectionItem[]>(
    () => [
      { id: 'cuenta', label: 'Cuenta', hint: 'Nombre, teléfono y correo', icon: UserCircle, group: 'Mi cuenta' },
      { id: 'seguridad', label: 'Seguridad', hint: 'Contraseña, 2 pasos, sesiones', icon: ShieldCheck, group: 'Mi cuenta' },
      { id: 'avisos', label: 'Avisos y app', hint: 'Notificaciones y sonido', icon: Bell, group: 'Este dispositivo' },
      { id: 'calendario', label: 'Calendario', hint: 'Tu agenda en Google o iPhone', icon: CalendarDays, group: 'Este dispositivo' },
    ],
    []
  );
  const tabIds = useMemo(() => tabs.map((t) => t.id), [tabs]);
  const [tab, setTab] = useActiveSection(tabIds, 'cuenta');
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];

  const infoDirty = !!profile && (info.name.trim() !== (profile.name ?? '').trim() || info.phone.trim() !== (profile.phone ?? '').trim());
  const emailDirty = !!(emailForm.email || emailForm.currentPassword);
  const passwordDirty = !!(passwordForm.currentPassword || passwordForm.newPassword || passwordForm.confirmPassword);
  // Los formularios viven en la pagina: cambiar de pestaña no borra nada; solo se avisa al salir
  const { dialog } = useUnsavedGuard(infoDirty || emailDirty || passwordDirty);
  const dirtyIds = [infoDirty || emailDirty ? 'cuenta' : '', passwordDirty ? 'seguridad' : ''].filter(Boolean);

  const selectTab = (id: string) => {
    if (id === tab) return;
    setTab(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) return <PageSkeleton variant="form" />;
  if (!profile) return null;

  const memberSince = new Date(profile.createdAt).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });

  const avatarControl = (size: 'lg' | 'sm') => (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => avatarInput.current?.click()}
        disabled={avatarBusy}
        className="group relative block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label="Cambiar foto de perfil"
      >
        <UserAvatar
          name={profile.name || profile.email}
          src={profile.avatar}
          className={size === 'lg' ? 'h-24 w-24 text-3xl shadow-xl shadow-primary/25 ring-4 ring-card' : 'h-16 w-16 text-xl shadow-lg shadow-primary/20'}
        />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Camera className="h-6 w-6" />
        </span>
        {avatarBusy && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45">
            <Loader2 className="h-6 w-6 animate-spin text-white" />
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => avatarInput.current?.click()}
        disabled={avatarBusy}
        className="absolute -bottom-0.5 -right-0.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow"
        aria-label="Cambiar foto de perfil"
      >
        <Camera className="h-4 w-4" />
      </button>
    </div>
  );

  const photoLinks = (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 lg:justify-center">
      <button type="button" onClick={() => avatarInput.current?.click()} disabled={avatarBusy} className="text-xs font-medium text-primary hover:underline disabled:opacity-50">
        {profile.avatar ? 'Cambiar foto' : 'Agregar foto'}
      </button>
      {profile.avatar && (
        <button type="button" onClick={handleAvatarRemove} disabled={avatarBusy} className="text-xs font-medium text-destructive hover:underline disabled:opacity-50">
          Quitar foto
        </button>
      )}
    </div>
  );

  // Tarjeta del perfil: arriba del menu en escritorio, compacta en celular
  const profileCard = (
    <Card className="mb-5 hidden overflow-hidden lg:block">
      <div className="h-16 bg-gradient-to-br from-primary/80 via-blue-500/70 to-sky-400/60" />
      <div className="-mt-12 flex flex-col items-center px-5 pb-5 text-center">
        {avatarControl('lg')}
        <p className="mt-3 w-full truncate text-lg font-semibold">{profile.name || 'Sin nombre'}</p>
        <p className="w-full truncate text-sm text-muted-foreground">{profile.email}</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Badge className="bg-primary/10 text-primary hover:bg-primary/10">{profile.roleName}</Badge>
        </div>
        <div className="mt-4 w-full space-y-1.5 border-t pt-4 text-left text-xs text-muted-foreground">
          <p className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{profile.tenantName}</span>
          </p>
          <p className="flex items-center gap-2">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" /> Miembro desde {memberSince}
          </p>
        </div>
        <div className="mt-3">{photoLinks}</div>
      </div>
    </Card>
  );

  return (
    <div className="mx-auto w-full max-w-7xl">
      <input
        ref={avatarInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // permite elegir la misma foto otra vez
          if (file) handleAvatarChange(file);
        }}
      />

      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Mi perfil</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tus datos, tu seguridad y cómo te avisa NIIX. Solo te afecta a ti.</p>
      </div>

      {/* Celular: resumen compacto */}
      <Card className="mb-4 flex items-center gap-4 p-4 lg:hidden">
        {avatarControl('sm')}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{profile.name || 'Sin nombre'}</p>
          <p className="truncate text-sm text-muted-foreground">{profile.email}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Badge className="bg-primary/10 text-primary hover:bg-primary/10">{profile.roleName}</Badge>
            <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <Building2 className="h-3 w-3" /> {profile.tenantName}
            </span>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10">
        <SectionNav items={tabs} active={tab} onSelect={selectTab} dirtyIds={dirtyIds} tour="profile-nav" header={profileCard} />

        <main className="min-w-0">
          <SectionStrip group={current.group} label={current.label} access="personal" />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="space-y-6"
            >
              {tab === 'cuenta' && (
                <div className="grid gap-6 2xl:grid-cols-2">
                  <Card className="p-5 sm:p-6">
                    <SectionTitle icon={UserCircle} title="Información personal" text="Así te ve tu equipo en NIIX." />
                    <form noValidate onSubmit={handleSaveInfo} className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="name">Nombre completo *</Label>
                          <Input id="name" value={info.name} maxLength={120} onChange={(e) => setInfo({ ...info, name: e.target.value })} disabled={saving !== null} autoComplete="name" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="phone">Teléfono</Label>
                          <Input id="phone" type="tel" placeholder="9611234567" maxLength={40} value={info.phone} onChange={(e) => setInfo({ ...info, phone: e.target.value })} disabled={saving !== null} autoComplete="tel" />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-3">
                        {infoDirty && saving !== 'info' && (
                          <button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => setInfo({ name: profile.name || '', phone: profile.phone || '' })}>
                            Descartar
                          </button>
                        )}
                        <SaveButton type="submit" saving={saving === 'info'} savedAt={savedAt.info} disabled={!infoDirty || (saving !== null && saving !== 'info')}>
                          Guardar cambios
                        </SaveButton>
                      </div>
                    </form>
                  </Card>

                  <Card className="p-5 sm:p-6">
                    <SectionTitle icon={Mail} title="Correo de acceso" text={<>Hoy entras con <strong className="text-foreground">{profile.email}</strong>.</>} />
                    <form noValidate onSubmit={handleSaveEmail} className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="newEmail">Nuevo correo *</Label>
                          <Input id="newEmail" type="email" placeholder="nuevo@correo.com" value={emailForm.email} onChange={(e) => setEmailForm({ ...emailForm, email: e.target.value })} disabled={saving !== null} autoComplete="email" required />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="emailPassword">Contraseña actual *</Label>
                          <PasswordInput id="emailPassword" value={emailForm.currentPassword} onChange={(currentPassword) => setEmailForm({ ...emailForm, currentPassword })} disabled={saving !== null} autoComplete="current-password" />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <SaveButton
                          type="submit"
                          saving={saving === 'email'}
                          savedAt={savedAt.email}
                          savedLabel="Correo cambiado"
                          icon={<Mail className="mr-2 h-4 w-4" />}
                          disabled={(saving !== null && saving !== 'email') || !emailForm.email || !emailForm.currentPassword}
                        >
                          Cambiar correo
                        </SaveButton>
                      </div>
                    </form>
                  </Card>
                </div>
              )}

              {tab === 'seguridad' && (
                <>
                  <Card className="p-5 sm:p-6">
                    <SectionTitle icon={KeyRound} title="Contraseña" text="Al cambiarla se cierran tus sesiones y vuelves a entrar con la nueva." />
                    <form noValidate onSubmit={handleSavePassword} className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                          <Label htmlFor="currentPassword">Contraseña actual *</Label>
                          <PasswordInput id="currentPassword" value={passwordForm.currentPassword} onChange={(currentPassword) => setPasswordForm({ ...passwordForm, currentPassword })} disabled={saving !== null} autoComplete="current-password" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="newPassword">Nueva contraseña *</Label>
                          <PasswordInput id="newPassword" value={passwordForm.newPassword} onChange={(newPassword) => setPasswordForm({ ...passwordForm, newPassword })} disabled={saving !== null} placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`} autoComplete="new-password" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="confirmNewPassword">Confirmar nueva *</Label>
                          <PasswordInput id="confirmNewPassword" value={passwordForm.confirmPassword} onChange={(confirmPassword) => setPasswordForm({ ...passwordForm, confirmPassword })} disabled={saving !== null} autoComplete="new-password" />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <SaveButton
                          type="submit"
                          saving={saving === 'password'}
                          savedAt={savedAt.password}
                          savedLabel="Contraseña cambiada"
                          icon={<KeyRound className="mr-2 h-4 w-4" />}
                          disabled={(saving !== null && saving !== 'password') || !passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword}
                        >
                          Cambiar contraseña
                        </SaveButton>
                      </div>
                    </form>
                  </Card>
                  {/* Verificacion en dos pasos (app de codigos) */}
                  <TwoFactorCard />
                  {/* Sesiones abiertas: ver equipos y cerrar uno, las demas o todas */}
                  <SessionsCard />
                </>
              )}

              {tab === 'avisos' && (
                <Card data-tour="profile-app" className="p-5 sm:p-6">
                  <SectionTitle icon={Smartphone} title="App y notificaciones" text="Se configuran en cada dispositivo: actívalas en tu celular y en tu PC por separado." />
                  <div className="grid gap-3 xl:grid-cols-2 [&>*]:min-w-0">
                    <InstallAppCard />
                    <PushNotificationsToggle />
                    <NotificationSoundToggle />
                    <WhatsAppModeToggle />
                    <SeasonalToggle />
                    <div className="xl:col-span-2">
                      <NotificationPrefsCard />
                    </div>
                  </div>
                </Card>
              )}

              {/* Calendario personal para Google Calendar / iPhone */}
              {tab === 'calendario' && <CalendarFeedCard />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {dialog}
    </div>
  );
}

function SectionTitle({ icon: Icon, title, text }: { icon: typeof Mail; title: string; text: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}
