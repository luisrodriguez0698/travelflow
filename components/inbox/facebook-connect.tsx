'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Loader2, Smartphone, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ChannelIcon } from './channel-icon';

export interface SignupConfig {
  appId: string | null;
  waConfigId: string | null;
  fbConfigId: string | null;
  graphVersion: string;
}

// ─── SDK de Facebook (se carga una sola vez) ───

interface FbLoginResponse {
  authResponse?: { code?: string } | null;
  status?: string;
}
interface FbSdk {
  init(opts: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }): void;
  login(cb: (r: FbLoginResponse) => void, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

let sdkPromise: Promise<FbSdk> | null = null;

function loadSdk(appId: string, version: string): Promise<FbSdk> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<FbSdk>((resolve, reject) => {
    const ready = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB!);
    };
    if (window.FB) return ready();
    window.fbAsyncInit = ready;
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/es_LA/sdk.js';
    s.async = true;
    s.defer = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error('No se pudo cargar Facebook. Revisa tu conexión o un bloqueador de anuncios.'));
    };
    document.body.appendChild(s);
  });
  return sdkPromise;
}

/** Carga el SDK al montar para que el clic abra la ventana sin esperas (los navegadores bloquean popups tardíos). */
function useFacebook(config: SignupConfig | null) {
  const [fb, setFb] = useState<FbSdk | null>(null);
  useEffect(() => {
    if (!config?.appId) return;
    let alive = true;
    loadSdk(config.appId, config.graphVersion)
      .then((sdk) => alive && setFb(sdk))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [config?.appId, config?.graphVersion]);
  return fb;
}

function loginForCode(fb: FbSdk, configId: string, extras?: Record<string, unknown>): Promise<string | null> {
  return new Promise((resolve) => {
    fb.login((r) => resolve(r.authResponse?.code ?? null), {
      config_id: configId,
      response_type: 'code',
      override_default_response_type: true,
      ...(extras ? { extras } : {}),
    });
  });
}

const isFacebookOrigin = (origin: string) => {
  try {
    const host = new URL(origin).hostname;
    return host === 'facebook.com' || host.endsWith('.facebook.com');
  } catch {
    return false;
  }
};

// ─── WhatsApp (Embedded Signup) ───

interface WaSession {
  phoneNumberId: string;
  wabaId: string;
}

export function WhatsAppConnectButton({ config, onDone, label = 'Conectar mi WhatsApp' }: { config: SignupConfig | null; onDone: () => void; label?: string }) {
  const fb = useFacebook(config);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const session = useRef<{ data: WaSession | null; cancelled: boolean }>({ data: null, cancelled: false });

  // Meta avisa por postMessage que numero y WABA eligio la persona
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isFacebookOrigin(event.origin) || typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data) as { type?: string; event?: string; data?: { phone_number_id?: string; waba_id?: string } };
        if (msg.type !== 'WA_EMBEDDED_SIGNUP') return;
        if (msg.event === 'CANCEL' || msg.event === 'ERROR') session.current.cancelled = true;
        else if (msg.data?.phone_number_id && msg.data.waba_id) {
          session.current.data = { phoneNumberId: msg.data.phone_number_id, wabaId: msg.data.waba_id };
        }
      } catch {
        // mensajes de Facebook que no son del registro
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const start = useCallback(
    async (coexistence: boolean) => {
      if (!fb || !config?.waConfigId) return;
      setChoosing(false);
      session.current = { data: null, cancelled: false };
      const code = await loginForCode(fb, config.waConfigId, {
        setup: {},
        sessionInfoVersion: '3',
        ...(coexistence ? { featureType: 'whatsapp_business_app_onboarding' } : {}),
      });
      if (!code) return toast.message('Se canceló la conexión con Facebook');
      // El postMessage puede llegar un instante despues del code
      for (let i = 0; i < 20 && !session.current.data && !session.current.cancelled; i++) {
        await new Promise((r) => setTimeout(r, 250));
      }
      const data = session.current.data;
      if (!data) return toast.error('Facebook no nos dijo qué número elegiste. Inténtalo de nuevo y termina todos los pasos.');

      setBusy(true);
      const res = await fetch('/api/inbox/connect/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, ...data, coexistence }),
      });
      const body = await res.json().catch(() => null);
      setBusy(false);
      if (!res.ok) return toast.error(body?.error ?? 'No se pudo conectar WhatsApp');
      toast.success(body.restored ? `Reconectado: regresaron ${body.conversations} chat(s)` : '¡WhatsApp conectado! Los mensajes nuevos llegarán a la bandeja');
      onDone();
    },
    [fb, config?.waConfigId, onDone],
  );

  if (!config?.appId || !config.waConfigId) return null;

  return (
    <>
      <motion.div whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }} className="inline-block">
        <Button onClick={() => setChoosing(true)} disabled={!fb || busy} className="bg-[#25D366] text-white shadow-sm hover:bg-[#1ebe5b]">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ChannelIcon channel="WHATSAPP" className="mr-2 h-5 w-5 bg-white/20" />}
          {busy ? 'Conectando…' : label}
        </Button>
      </motion.div>

      <AlertDialog open={choosing} onOpenChange={setChoosing}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cómo usas tu número?</AlertDialogTitle>
            <AlertDialogDescription>Después se abre Facebook para elegir tu negocio y tu número. Toma un par de minutos.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-3">
            <ChoiceCard
              icon={<Smartphone className="h-5 w-5" />}
              title="Ya uso WhatsApp Business en mi celular"
              text="Sigues contestando desde el celular y también desde NIIX. Tus chats y contactos se mantienen. Te pedirá escanear un código QR."
              badge="Recomendado"
              onClick={() => start(true)}
            />
            <ChoiceCard
              icon={<Sparkles className="h-5 w-5" />}
              title="Número nuevo, solo en NIIX"
              text="Un número que no tiene WhatsApp instalado. Te llegará un código por SMS o llamada para verificarlo."
              onClick={() => start(false)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ChoiceCard({ icon, title, text, badge, onClick }: { icon: React.ReactNode; title: string; text: string; badge?: string; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="group flex gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-[#25D366] hover:bg-[#25D366]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366]/10 text-[#128C7E]">{icon}</span>
      <span className="space-y-1">
        <span className="flex items-center gap-2 font-medium">
          {title}
          {badge && <span className="rounded-full bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-semibold text-[#128C7E]">{badge}</span>}
        </span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
    </motion.button>
  );
}

// ─── Facebook e Instagram ───

interface PageOption {
  id: string;
  name: string;
  instagram: { id: string; username: string | null } | null;
}

export function FacebookPagesButton({ config, onDone }: { config: SignupConfig | null; onDone: () => void }) {
  const fb = useFacebook(config);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<{ blob: string; pages: PageOption[] } | null>(null);

  const start = async () => {
    if (!fb || !config?.fbConfigId) return;
    const code = await loginForCode(fb, config.fbConfigId);
    if (!code) return toast.message('Se canceló la conexión con Facebook');
    setBusy(true);
    const res = await fetch('/api/inbox/connect/facebook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(body?.error ?? 'No se pudo conectar con Facebook');
    setPicker(body);
  };

  if (!config?.appId || !config.fbConfigId) return null;

  return (
    <>
      <motion.div whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }} className="inline-block">
        <Button onClick={start} disabled={!fb || busy} className="bg-[#0866FF] text-white shadow-sm hover:bg-[#0757d9]">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ChannelIcon channel="MESSENGER" className="mr-2 h-5 w-5 bg-white/20" />}
          {busy ? 'Buscando tus páginas…' : 'Conectar con Facebook'}
        </Button>
      </motion.div>
      {picker && (
        <PagePicker
          {...picker}
          onClose={() => setPicker(null)}
          onDone={() => {
            setPicker(null);
            onDone();
          }}
        />
      )}
    </>
  );
}

function PagePicker({ blob, pages, onClose, onDone }: { blob: string; pages: PageOption[]; onClose: () => void; onDone: () => void }) {
  const [pageId, setPageId] = useState(pages[0]?.id ?? '');
  const page = pages.find((p) => p.id === pageId);
  const [messenger, setMessenger] = useState(true);
  const [instagram, setInstagram] = useState(!!pages[0]?.instagram);
  const [busy, setBusy] = useState(false);

  const pick = (p: PageOption) => {
    setPageId(p.id);
    setInstagram(!!p.instagram);
  };

  const submit = async () => {
    setBusy(true);
    const res = await fetch('/api/inbox/connect/facebook/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blob, pageId, messenger, instagram: instagram && !!page?.instagram }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(body?.error ?? 'No se pudo conectar la página');
    toast.success(`¡Listo! Conectado: ${(body.connected as string[]).join(' e ')}`);
    onDone();
  };

  return (
    <AlertDialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Elige la página de tu agencia</AlertDialogTitle>
          <AlertDialogDescription>Los mensajes de esa página (y de su Instagram) llegarán a la bandeja de todo el equipo.</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {pages.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => pick(p)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all',
                p.id === pageId ? 'border-[#0866FF] bg-[#0866FF]/5 ring-1 ring-[#0866FF]' : 'hover:bg-muted/50',
              )}
            >
              <ChannelIcon channel="MESSENGER" className="h-8 w-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{p.instagram ? `Instagram: @${p.instagram.username ?? p.instagram.id}` : 'Sin Instagram profesional ligado'}</span>
              </span>
              {p.id === pageId && <Check className="h-4 w-4 text-[#0866FF]" />}
            </button>
          ))}
        </div>

        <div className="space-y-2 rounded-xl bg-muted/40 p-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={messenger} onCheckedChange={(v) => setMessenger(v === true)} />
            <ChannelIcon channel="MESSENGER" className="h-5 w-5" /> Mensajes de Facebook (Messenger)
          </label>
          <label className={cn('flex items-center gap-2 text-sm', !page?.instagram && 'opacity-50')}>
            <Checkbox checked={instagram && !!page?.instagram} disabled={!page?.instagram} onCheckedChange={(v) => setInstagram(v === true)} />
            <ChannelIcon channel="INSTAGRAM" className="h-5 w-5" /> Mensajes directos de Instagram
          </label>
          {!page?.instagram && <p className="text-[11px] text-muted-foreground">Para Instagram, la cuenta debe ser profesional (empresa o creador) y estar ligada a esta página.</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
          <Button onClick={submit} disabled={busy || !pageId || (!messenger && !(instagram && page?.instagram))}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Conectar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
