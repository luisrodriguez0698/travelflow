// Lectura de errores desde la API de Sentry para el Centro de monitoreo del admin.
// Solo en el servidor: el token (de solo lectura) nunca llega al navegador.
// Variables: SENTRY_API_TOKEN (scopes event:read, project:read), SENTRY_ORG,
// SENTRY_PROJECT y, si la cuenta esta en Europa, SENTRY_API_URL=https://de.sentry.io

export interface SentryIssue {
  id: string;
  title: string;
  culprit: string;
  level: string;
  count: number;
  users: number;
  lastSeen: string;
  firstSeen: string;
  permalink: string;
}

export type SentrySnapshot =
  | { status: 'off'; missing: string[] }
  | { status: 'error'; message: string }
  | { status: 'ok'; unresolved: number; newToday: number; issues: SentryIssue[]; issuesUrl: string };

const CACHE_MS = 60_000;
let cache: { at: number; data: SentrySnapshot } | null = null;

const SLUG = /^[a-z0-9][a-z0-9_-]{0,99}$/i;

function config() {
  const token = process.env.SENTRY_API_TOKEN || '';
  const org = process.env.SENTRY_ORG || '';
  const project = process.env.SENTRY_PROJECT || '';
  const missing = [!token && 'SENTRY_API_TOKEN', !org && 'SENTRY_ORG', !project && 'SENTRY_PROJECT'].filter(Boolean) as string[];
  const base = (process.env.SENTRY_API_URL || 'https://sentry.io').replace(/\/+$/, '');
  return { token, org, project, missing, base };
}

async function sentryGet(url: string, token: string) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 401 || res.status === 403) throw new Error('El token de Sentry no es válido o no tiene permiso de lectura');
  if (res.status === 404) throw new Error('No se encontró la organización o el proyecto de Sentry (revisa SENTRY_ORG y SENTRY_PROJECT)');
  if (!res.ok) throw new Error(`Sentry respondió ${res.status}`);
  return res;
}

const hits = (res: Response, fallback: number) => {
  const n = Number(res.headers.get('x-hits'));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

type RawIssue = {
  id: string;
  title?: string;
  culprit?: string;
  level?: string;
  count?: string | number;
  userCount?: number;
  lastSeen?: string;
  firstSeen?: string;
  permalink?: string;
};

/** Errores sin resolver (ultimas 24 h) y los 5 mas frecuentes. Cache de 60 s para no gastar la API. */
export async function sentrySnapshot(): Promise<SentrySnapshot> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const { token, org, project, missing, base } = config();
  if (missing.length) return { status: 'off', missing };
  if (!SLUG.test(org) || !SLUG.test(project)) return { status: 'error', message: 'SENTRY_ORG o SENTRY_PROJECT tienen un formato inválido' };

  const issuesApi = `${base}/api/0/projects/${org}/${project}/issues/`;
  const issuesUrl = `https://${org}.sentry.io/issues/?query=is%3Aunresolved&statsPeriod=24h`;
  let data: SentrySnapshot;
  try {
    const [top, fresh] = await Promise.all([
      sentryGet(`${issuesApi}?${new URLSearchParams({ query: 'is:unresolved', statsPeriod: '24h', sort: 'freq', limit: '5' })}`, token),
      sentryGet(`${issuesApi}?${new URLSearchParams({ query: 'is:unresolved firstSeen:-24h', statsPeriod: '24h', limit: '1' })}`, token),
    ]);
    const list = ((await top.json()) as RawIssue[]) ?? [];
    const freshList = ((await fresh.json()) as RawIssue[]) ?? [];
    data = {
      status: 'ok',
      unresolved: hits(top, list.length),
      newToday: hits(fresh, freshList.length),
      issuesUrl,
      issues: list.slice(0, 5).map((i) => ({
        id: String(i.id),
        title: String(i.title ?? 'Error').slice(0, 200),
        culprit: String(i.culprit ?? '').slice(0, 200),
        level: String(i.level ?? 'error'),
        count: Number(i.count ?? 0) || 0,
        users: Number(i.userCount ?? 0) || 0,
        lastSeen: String(i.lastSeen ?? ''),
        firstSeen: String(i.firstSeen ?? ''),
        // Solo enlaces de Sentry (nunca un enlace arbitrario en el panel)
        permalink: typeof i.permalink === 'string' && /^https:\/\/([a-z0-9-]+\.)*sentry\.io\//i.test(i.permalink) ? i.permalink : issuesUrl,
      })),
    };
  } catch (error) {
    data = { status: 'error', message: error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Sentry no respondió a tiempo' };
  }
  cache = { at: Date.now(), data };
  return data;
}
