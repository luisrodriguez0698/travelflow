'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowLeft, BellRing, Copy, Eye, Loader2, Lock, PlugZap, Star, Unplug, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { MiniBar, toneFor, usagePct } from '@/components/billing/plan-usage';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { CHANNELS, VISIBILITIES, VISIBILITY_INFO, WA_TEMPLATE_KEY_LIST, WA_TEMPLATE_KEYS, type Channel, type ConnectionDTO, type Visibility, type WaTemplateKey } from '@/lib/inbox-shared';
import { ChannelBadge } from './conversation-panel';
import { ChannelIcon } from './channel-icon';
import { HoursSettings } from './hours-settings';
import { FacebookPagesButton, WhatsAppConnectButton, type SignupConfig } from './facebook-connect';

interface ConnData {
  connections: ConnectionDTO[];
  canManageShared: boolean;
  webhookReady: boolean;
  signup: SignupConfig;
}
interface SettingsData {
  autoReminders: boolean;
  templates: { key: string; metaName: string; language: string }[];
  quota: { used: number; limit: number | null; resetsAt: string };
  canManage: boolean;
}

const FIELDS: Record<Channel, { id: string; idHelp: string; parent: string | null; parentHelp: string; token: string }> = {
  WHATSAPP: {
    id: 'Phone number ID',
    idHelp: 'WhatsApp › Configuración de la API, debajo de tu número',
    parent: 'WhatsApp Business Account ID (WABA)',
    parentHelp: 'En la misma pantalla, arriba',
    token: 'Token de acceso permanente (usuario del sistema)',
  },
  MESSENGER: { id: 'ID de la página de Facebook', idHelp: 'Página › Información › ID de la página', parent: null, parentHelp: '', token: 'Token de la página' },
  INSTAGRAM: {
    id: 'ID de la cuenta de Instagram profesional',
    idHelp: 'Configuración de la app › Instagram › cuentas conectadas',
    parent: 'ID de la página de Facebook ligada',
    parentHelp: 'La página a la que está vinculado tu Instagram',
    token: 'Token de la página',
  },
};

export function InboxConnections() {
  const [data, setData] = useState<ConnData | null>(null);
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ channel: Channel; externalId?: string; parentId?: string } | null>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([fetch('/api/inbox/connections', { cache: 'no-store' }), fetch('/api/inbox/settings', { cache: 'no-store' })]);
    const [ja, jb] = await Promise.all([a.json().catch(() => null), b.json().catch(() => null)]);
    if (!a.ok) {
      setError(ja?.error ?? 'No se pudo cargar');
      return;
    }
    setData(ja);
    if (b.ok) setSettings(jb);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <Card className="p-8 text-center">
        <PlugZap className="mx-auto h-8 w-8 text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">{error}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link href="/mejorar?modulo=omnicanal">Ver planes</Link>
        </Button>
      </Card>
    );
  }
  if (!data) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const mine = data.connections.filter((c) => c.channel === 'WHATSAPP' && c.mine);
  const others = data.connections.filter((c) => c.channel === 'WHATSAPP' && !c.mine);
  const shared = data.connections.filter((c) => c.channel !== 'WHATSAPP');
  const activeShared = (ch: Channel) => shared.some((c) => c.channel === ch && c.status !== 'DISCONNECTED');
  // Con la app de Meta configurada, el boton de un clic es el principal y los IDs quedan como avanzado
  const waOneClick = !!(data.signup?.appId && data.signup.waConfigId);
  const fbOneClick = !!(data.signup?.appId && data.signup.fbConfigId);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/bandeja" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Bandeja
        </Link>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <PlugZap className="h-6 w-6 text-primary" /> Conexiones
        </h1>
        <p className="text-sm text-muted-foreground">Tu WhatsApp es tuyo: solo tú (y quien supervisa) ve esos chats. Facebook e Instagram son de la agencia y los ve todo el equipo.</p>
      </div>

      {!data.webhookReady && (
        <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <p>Falta terminar la configuración del servidor (llaves de Meta). Los mensajes no llegarán hasta que se configure.</p>
        </div>
      )}

      {/* Mi WhatsApp */}
      <Section title="Mi WhatsApp" description="Conecta tu número de WhatsApp Business. Tus clientes te siguen escribiendo al mismo número.">
        {mine.map((c) => (
          <ConnectionRow key={c.id} c={c} canDefault={data.canManageShared} onChanged={load} onReconnect={() => setAdding({ channel: c.channel, externalId: c.externalId, parentId: c.parentId ?? undefined })} />
        ))}
        {!mine.some((c) => c.status !== 'DISCONNECTED') && (
          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppConnectButton config={data.signup} onDone={load} />
            <Button variant={waOneClick ? 'ghost' : 'outline'} size={waOneClick ? 'sm' : 'default'} className={cn(waOneClick && 'text-muted-foreground')} onClick={() => setAdding({ channel: 'WHATSAPP' })}>
              {!waOneClick && <ChannelIcon channel="WHATSAPP" className="mr-2 h-5 w-5" />}
              {waOneClick ? 'Conectar con IDs (avanzado)' : 'Conectar mi WhatsApp'}
            </Button>
          </div>
        )}
      </Section>

      {/* Facebook e Instagram */}
      <Section title="Facebook e Instagram de la agencia" description={data.canManageShared ? 'Los chats de la página y de Instagram llegan a todo el equipo.' : 'Solo quien administra la agencia puede conectarlos.'}>
        {shared.map((c) => (
          <ConnectionRow key={c.id} c={c} canDefault={false} onChanged={load} onReconnect={data.canManageShared ? () => setAdding({ channel: c.channel, externalId: c.externalId, parentId: c.parentId ?? undefined }) : undefined} />
        ))}
        {data.canManageShared && (
          <div className="flex flex-wrap items-center gap-2">
            {fbOneClick && (!activeShared('MESSENGER') || !activeShared('INSTAGRAM')) && <FacebookPagesButton config={data.signup} onDone={load} />}
            {!activeShared('MESSENGER') && (
              <Button variant={fbOneClick ? 'ghost' : 'outline'} size={fbOneClick ? 'sm' : 'default'} className={cn(fbOneClick && 'text-muted-foreground')} onClick={() => setAdding({ channel: 'MESSENGER' })}>
                <ChannelIcon channel="MESSENGER" className="mr-2 h-5 w-5" /> {fbOneClick ? 'Facebook con IDs' : 'Conectar Facebook'}
              </Button>
            )}
            {!activeShared('INSTAGRAM') && (
              <Button variant={fbOneClick ? 'ghost' : 'outline'} size={fbOneClick ? 'sm' : 'default'} className={cn(fbOneClick && 'text-muted-foreground')} onClick={() => setAdding({ channel: 'INSTAGRAM' })}>
                <ChannelIcon channel="INSTAGRAM" className="mr-2 h-5 w-5" /> {fbOneClick ? 'Instagram con IDs' : 'Conectar Instagram'}
              </Button>
            )}
          </div>
        )}
      </Section>

      {/* WhatsApp del equipo (solo admin) */}
      {data.canManageShared && others.length > 0 && (
        <Section title="WhatsApp del equipo" description="Elige el número principal: desde ahí salen los avisos de ventas cuyo asesor no tiene WhatsApp conectado.">
          {others.map((c) => (
            <ConnectionRow key={c.id} c={c} canDefault onChanged={load} />
          ))}
        </Section>
      )}

      <HoursSettings />

      {settings && <AutoReminders settings={settings} onSaved={load} />}

      {adding && <ConnectForm initial={adding} onClose={() => setAdding(null)} onDone={load} />}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card className="space-y-3 p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </Card>
  );
}

const VIS_ICON: Record<Visibility, typeof Lock> = { PRIVATE: Lock, SUPERVISORS: Eye, TEAM: Users };

/** ¿Quien ve los chats de este WhatsApp? Lo decide solo el dueño; los demas lo ven como informacion. */
function VisibilityPicker({ c, onChanged }: { c: ConnectionDTO; onChanged: () => void }) {
  const [value, setValue] = useState<Visibility>(c.visibility);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(c.visibility), [c.visibility]);

  if (!c.mine) {
    const Icon = VIS_ICON[c.visibility];
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> Sus chats: <b className="font-medium text-foreground">{VISIBILITY_INFO[c.visibility].label}</b> · lo decide {c.ownerName ?? 'el dueño'}
      </p>
    );
  }

  const pick = async (v: Visibility) => {
    if (v === value || busy) return;
    const prev = value;
    setValue(v); // al instante
    setBusy(true);
    const res = await fetch(`/api/inbox/connections/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility: v }) });
    setBusy(false);
    if (!res.ok) {
      setValue(prev);
      return toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo guardar');
    }
    toast.success(`Tus chats: ${VISIBILITY_INFO[v].label.toLowerCase()}`);
    onChanged();
  };

  return (
    <div className="space-y-1.5 pb-1">
      <Label className="text-xs">¿Quién ve tus chats?</Label>
      <div className="grid gap-2 sm:grid-cols-3">
        {VISIBILITIES.map((v) => {
          const Icon = VIS_ICON[v];
          const on = v === value;
          return (
            <button
              key={v}
              type="button"
              onClick={() => pick(v)}
              aria-pressed={on}
              className={cn(
                'rounded-xl border p-2.5 text-left transition',
                on ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-400 dark:bg-emerald-500/10' : 'hover:bg-muted/50'
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Icon className="h-3.5 w-3.5" /> {VISIBILITY_INFO[v].label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{VISIBILITY_INFO[v].hint}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">Esto es solo tuyo: nadie más, ni quien administra, puede cambiarlo. Los chats que te asignen o que compartas siempre los ven ellos.</p>
    </div>
  );
}

function ConnectionRow({ c, canDefault, onChanged, onReconnect }: { c: ConnectionDTO; canDefault: boolean; onChanged: () => void; onReconnect?: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [welcome, setWelcome] = useState(c.welcomeText ?? '');
  const [saving, setSaving] = useState(false);
  const off = c.status === 'DISCONNECTED';

  const patch = async (body: Record<string, unknown>, ok: string) => {
    setSaving(true);
    const res = await fetch(`/api/inbox/connections/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    setSaving(false);
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo guardar');
    toast.success(ok);
    onChanged();
  };
  const disconnect = async () => {
    const res = await fetch(`/api/inbox/connections/${c.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo desconectar');
    toast.success('Desconectado. Los chats se guardan.');
    onChanged();
  };

  return (
    <div className={cn('rounded-xl border p-4', off && 'bg-muted/40')}>
      <div className="flex flex-wrap items-center gap-2">
        <ChannelBadge channel={c.channel} />
        <span className="font-medium">{c.displayName || c.externalId}</span>
        {c.isDefault && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
            <Star className="h-2.5 w-2.5" /> Principal
          </span>
        )}
        <span
          className={cn(
            'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
            c.status === 'ACTIVE' && 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
            c.status === 'ERROR' && 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
            off && 'bg-muted text-muted-foreground'
          )}
        >
          {c.status === 'ACTIVE' ? 'Conectado' : c.status === 'ERROR' ? 'Con error' : 'Desconectado'}
        </span>
        <span className="ml-auto text-xs text-muted-foreground">
          {c.ownerName ? `${c.ownerName} · ` : ''}
          {c.conversations} chat{c.conversations === 1 ? '' : 's'}
        </span>
      </div>
      {c.lastError && <p className="mt-2 text-xs text-red-600">{c.lastError}</p>}
      {off ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>Desconectado el {c.disconnectedAt ? format(new Date(c.disconnectedAt), "d 'de' MMMM", { locale: es }) : '—'}. Sus chats siguen en «Desconectados» y regresan si lo vuelves a conectar.</span>
          {onReconnect && (
            <Button size="sm" variant="outline" onClick={onReconnect}>
              Reconectar
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {c.channel === 'WHATSAPP' && c.ownerUserId && <VisibilityPicker c={c} onChanged={onChanged} />}
          <Label className="text-xs">Bienvenida automática (al primer mensaje y cuando vuelve después de 24 h)</Label>
          <Textarea value={welcome} onChange={(e) => setWelcome(e.target.value)} maxLength={1000} rows={2} placeholder="¡Hola! 👋 Gracias por escribir a Viajes … En un momento te atiende un asesor." />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={saving || welcome === (c.welcomeText ?? '')} onClick={() => patch({ welcomeText: welcome.trim() || null }, 'Bienvenida guardada')}>
              Guardar bienvenida
            </Button>
            {canDefault && c.channel === 'WHATSAPP' && !c.isDefault && (
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => patch({ isDefault: true }, 'Número principal actualizado')}>
                <Star className="mr-1 h-3.5 w-3.5" /> Hacer principal
              </Button>
            )}
            {onReconnect && c.status === 'ERROR' && (
              <Button size="sm" variant="outline" onClick={onReconnect}>
                Renovar token
              </Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto text-red-600 hover:text-red-700" onClick={() => setConfirm(true)}>
              <Unplug className="mr-1 h-3.5 w-3.5" /> Desconectar
            </Button>
          </div>
        </div>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desconectar {c.displayName || 'este canal'}?</AlertDialogTitle>
            <AlertDialogDescription>
              Dejarán de llegar mensajes nuevos aquí y se borra el token. Los {c.conversations} chats se guardan como historial; si vuelves a conectar este mismo número o página, regresan con todo y su historial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={disconnect}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ConnectForm({ initial, onClose, onDone }: { initial: { channel: Channel; externalId?: string; parentId?: string }; onClose: () => void; onDone: () => void }) {
  const f = FIELDS[initial.channel];
  const [externalId, setExternalId] = useState(initial.externalId ?? '');
  const [parentId, setParentId] = useState(initial.parentId ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const res = await fetch('/api/inbox/connections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: initial.channel, externalId: externalId.trim(), parentId: f.parent ? parentId.trim() : null, accessToken: token.trim() }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(body?.error ?? 'No se pudo conectar');
    toast.success(body.restored ? `Reconectado: regresaron ${body.conversations} chat(s)` : '¡Conectado! Los mensajes nuevos llegarán a la bandeja');
    onClose();
    onDone();
  };

  return (
    <AlertDialog open onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Conectar {CHANNELS[initial.channel].label}</AlertDialogTitle>
          <AlertDialogDescription>Los datos salen de developers.facebook.com, en tu app. Se comprueban con Meta antes de guardar y el token se guarda cifrado.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{f.id}</Label>
            <Input value={externalId} onChange={(e) => setExternalId(e.target.value)} inputMode="numeric" placeholder="1234567890" />
            <p className="text-[11px] text-muted-foreground">{f.idHelp}</p>
          </div>
          {f.parent && (
            <div className="space-y-1">
              <Label>{f.parent}</Label>
              <Input value={parentId} onChange={(e) => setParentId(e.target.value)} inputMode="numeric" placeholder="1234567890" />
              <p className="text-[11px] text-muted-foreground">{f.parentHelp}</p>
            </div>
          )}
          <div className="space-y-1">
            <Label>{f.token}</Label>
            <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAAG…" />
          </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
          <Button onClick={submit} disabled={busy || !externalId.trim() || !token.trim() || (!!f.parent && !parentId.trim())}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Conectar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function AutoReminders({ settings, onSaved }: { settings: SettingsData; onSaved: () => void }) {
  const [on, setOn] = useState(settings.autoReminders);
  const [rows, setRows] = useState<Record<WaTemplateKey, { metaName: string; language: string }>>(() =>
    Object.fromEntries(
      WA_TEMPLATE_KEY_LIST.map((k) => {
        const t = settings.templates.find((x) => x.key === k);
        return [k, { metaName: t?.metaName ?? '', language: t?.language ?? 'es_MX' }];
      })
    ) as Record<WaTemplateKey, { metaName: string; language: string }>
  );
  const [busy, setBusy] = useState(false);
  const pct = usagePct(settings.quota.used, settings.quota.limit);

  const save = async (next: { autoReminders?: boolean; withTemplates?: boolean }) => {
    setBusy(true);
    const res = await fetch('/api/inbox/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(next.autoReminders !== undefined ? { autoReminders: next.autoReminders } : {}),
        ...(next.withTemplates ? { templates: WA_TEMPLATE_KEY_LIST.map((key) => ({ key, metaName: rows[key].metaName.trim(), language: rows[key].language.trim() || 'es_MX' })) } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo guardar');
      return false;
    }
    toast.success('Guardado');
    onSaved();
    return true;
  };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <BellRing className="h-4 w-4 text-primary" /> Recordatorios de pago automáticos
          </h2>
          <p className="text-sm text-muted-foreground">Se envían por WhatsApp a clientes que aceptaron recibir avisos, desde el número del asesor de la venta (o el principal), entre 9:00 y 20:00.</p>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            checked={on}
            disabled={!settings.canManage || busy}
            onCheckedChange={async (v) => {
              setOn(v);
              if (!(await save({ autoReminders: v }))) setOn(!v);
            }}
            aria-label="Activar recordatorios automáticos"
          />
          <span className="text-sm font-medium">{on ? 'Activados' : 'Apagados'}</span>
        </div>
      </div>

      {/* Uso del mes (limite del plan, no se acumula) */}
      <div className="rounded-xl border bg-muted/30 p-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-medium">Usados este mes</span>
          <span className="tabular-nums text-muted-foreground">
            <b className="text-foreground">{settings.quota.used}</b>
            {settings.quota.limit != null ? ` de ${settings.quota.limit}` : ' · sin límite'}
          </span>
        </div>
        <MiniBar pct={pct ?? 4} tone={toneFor(pct)} />
        <p className="mt-1.5 text-[11px] text-muted-foreground">Se reinicia el {format(new Date(settings.quota.resetsAt), "d 'de' MMMM", { locale: es })}. Lo que no uses no se acumula. Al llegar al límite se pausan hasta el siguiente mes.</p>
      </div>

      {/* Plantillas de Meta */}
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Registra cada plantilla en el <b>Administrador de WhatsApp › Plantillas</b> (categoría <b>Utility</b>, idioma español) con este texto, y cuando Meta la apruebe escribe aquí su nombre.
        </p>
        {WA_TEMPLATE_KEY_LIST.map((k) => {
          const def = WA_TEMPLATE_KEYS[k];
          return (
            <div key={k} className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{def.label}</p>
                <span className="text-[11px] text-muted-foreground">{def.when}</span>
              </div>
              <div className="mt-2 flex items-start gap-2 rounded-lg bg-muted/50 p-2 text-xs">
                <p className="flex-1 whitespace-pre-wrap">{def.sample}</p>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Copiar texto"
                  onClick={() => navigator.clipboard.writeText(def.sample).then(() => toast.success('Texto copiado'))}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_7rem]">
                <Input
                  value={rows[k].metaName}
                  disabled={!settings.canManage}
                  onChange={(e) => setRows((r) => ({ ...r, [k]: { ...r[k], metaName: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') } }))}
                  placeholder={`Nombre en Meta (p. ej. ${def.suggestedName})`}
                />
                <Input value={rows[k].language} disabled={!settings.canManage} onChange={(e) => setRows((r) => ({ ...r, [k]: { ...r[k], language: e.target.value } }))} placeholder="es_MX" />
              </div>
            </div>
          );
        })}
        {settings.canManage && (
          <Button variant="outline" disabled={busy} onClick={() => save({ withTemplates: true })}>
            Guardar plantillas
          </Button>
        )}
        <p className="text-[11px] text-muted-foreground">
          Para que un cliente reciba avisos, marca «Acepta avisos por WhatsApp» en su ficha. Es un requisito de Meta.
        </p>
      </div>
    </Card>
  );
}
