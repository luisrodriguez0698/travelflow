import { NextAuthOptions } from 'next-auth';
import type { Prisma } from '@prisma/client';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { openUserSession, SESSION_IDLE_MS, TOUCH_EVERY_MS } from './user-sessions';
import { ALL_MODULES, resolvePermissionList, isProtectedRole } from './permissions';
import { rateLimit } from './rate-limit';
import { clientIp } from './client-ip';
import { accessState, asBadgeStyle, CORE_MODULES, filterPermissionsByPlan, PLAN_FEATURES, planModules, type SessionPlan } from './plans';
import { checkSecondFactor } from './totp';
import { sendBillingEmail } from './emails/billing-email';
import { getPlatformSettings, isPlatformAdminEmail } from './platform-core';
import { logSecurityEvent } from './security-events';

// Plan de la agencia: recorta los modulos del rol y dice si la cuenta esta bloqueada
// Consulta aparte y tolerante: si la tabla de suscripciones aun no existe (falta
// prisma db push) o falla, nadie se queda sin entrar: se trata como sin plan.
// Planes a la venta (para decir "disponible en Pro"), en memoria 60 s
let plansCache: { at: number; plans: { name: string; modules: string[] }[] } | null = null;
async function sellablePlans() {
  if (plansCache && Date.now() - plansCache.at < 60_000) return plansCache.plans;
  try {
    const plans = await prisma.plan.findMany({ where: { isActive: true }, orderBy: [{ priceMonthly: 'asc' }], select: { name: true, modules: true } });
    plansCache = { at: Date.now(), plans };
    return plans;
  } catch {
    return [];
  }
}

async function planGate(tenantId: string, permissions: string[]) {
  let sub = null;
  try {
    sub = await prisma.subscription.findUnique({ where: { tenantId }, include: { plan: true } });
  } catch (error) {
    console.error('Plan check failed (¿falta prisma db push?):', error);
  }
  const settings = await getPlatformSettings();
  const modules = planModules(sub);
  const allowed = filterPermissionsByPlan(permissions, modules);

  // Lo que su rol podria usar pero su plan no incluye: se muestra con candado
  let plan: SessionPlan | null = null;
  if (sub?.plan && modules) {
    const roleModules = new Set(permissions.map((p) => p.split(':')[0]));
    const lockedKeys = [
      ...Array.from(roleModules).filter((m) => !CORE_MODULES.includes(m as never) && !modules.includes(m)),
      ...PLAN_FEATURES.filter((f) => !modules.includes(f)),
    ];
    const plans = lockedKeys.length ? await sellablePlans() : [];
    plan = {
      name: sub.plan.name,
      badgeStyle: asBadgeStyle(sub.plan.badgeStyle),
      features: PLAN_FEATURES.filter((f) => modules.includes(f)),
      locked: Object.fromEntries(lockedKeys.map((k) => [k, plans.find((p) => p.modules.includes(k))?.name ?? null])),
    };
  }
  return {
    permissions: allowed,
    accountBlocked: accessState(sub ?? null, settings).blocked,
    plan,
  };
}

// Permisos efectivos de la sesion: "ventas" (ver) + "ventas:create", etc.
function resolvePermissions(user: {
  role: string;
  roleRef: { permissions: unknown; name: string; isDefault: boolean } | null;
}): string[] {
  // El rol Admin protegido siempre tiene TODO, incluidos modulos agregados despues
  // (su lista se guardo al crear la agencia y no los incluiria).
  if (user.roleRef && isProtectedRole(user.roleRef)) return resolvePermissionList([...ALL_MODULES]);
  return user.roleRef
    ? resolvePermissionList(user.roleRef.permissions)
    : user.role === 'ADMIN'
      ? resolvePermissionList([...ALL_MODULES])
      : [];
}

/** Correo "entraron a tu cuenta del panel" (hora, navegador, IP). Nunca lanza error. */
async function sendLoginAlert(email: string, userAgent?: string, ip?: string) {
  const when = new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date());
  await sendBillingEmail({
    to: email,
    subject: 'Entraron a tu cuenta del panel de NIIX',
    heading: 'Nuevo inicio de sesión en el panel',
    paragraphs: [
      `Fecha: ${when} (hora del centro de México).`,
      `Navegador: ${(userAgent ?? 'desconocido').slice(0, 160)}`,
      `IP: ${ip || 'desconocida'}`,
      'Si fuiste tú, no tienes que hacer nada. Si no fuiste tú, entra a Mi cuenta en el panel, cambia tu contraseña y usa «Cerrar sesión en todos los equipos».',
    ],
    ctaLabel: 'Revisar mi cuenta',
    ctaPath: '/login',
    tone: 'warn',
  });
}

/** Datos de la sesion al entrar (permisos del rol + lo que permite el plan). */
async function sessionUserFor(user: Prisma.UserGetPayload<{ include: { tenant: true; roleRef: true } }>) {
  // Get permissions from role, fallback to all for legacy ADMIN users
  const { permissions, accountBlocked, plan } = await planGate(user.tenantId, resolvePermissions(user));
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    tenantId: user.tenantId,
    tenantName: user.tenant.name,
    role: user.role,
    permissions,
    ownDataOnly: user.roleRef?.ownDataOnly ?? false,
    avatar: user.avatar,
    accountBlocked,
    plan,
    demo: user.tenant.isDemo,
    platformOnly: user.tenant.isPlatform,
    sv: user.sessionVersion,
  };
}

const VIEW_AS_MAX_MS = 2 * 60 * 60 * 1000;

/** Termina "ver como la agencia" y regresa el nombre de la agencia propia. */
function endViewAs(token: Record<string, unknown>) {
  if (token.viewAs && token.homeTenantName !== undefined) token.tenantName = token.homeTenantName;
  delete token.viewAs;
  delete token.viewAsName;
  delete token.viewAsSince;
  delete token.viewAsRequest;
  delete token.homeTenantName;
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        code: { label: 'Code', type: 'text' },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }
        const reqHeaders = req?.headers as Record<string, string | undefined> | undefined;
        const loginEmail = credentials.email.toLowerCase();

        // Rate limit: 10 intentos por email cada 15 minutos
        const rl = rateLimit(`login:${credentials.email.toLowerCase()}`, 10, 15 * 60 * 1000);
        if (!rl.allowed) {
          void logSecurityEvent({ type: 'LOGIN_BLOCKED', email: loginEmail, headers: reqHeaders, onceKey: `login:${loginEmail}` });
          throw new Error(`Demasiados intentos. Intenta de nuevo en ${rl.retryAfterSeconds} segundos.`);
        }
        // Y por IP: evita que alguien pruebe muchos correos distintos desde el mismo lugar
        const ip = clientIp(reqHeaders);
        const ipRl = rateLimit(`login-ip:${ip}`, 30, 15 * 60 * 1000);
        if (!ipRl.allowed) {
          void logSecurityEvent({ type: 'LOGIN_IP_BLOCKED', email: loginEmail, headers: reqHeaders, onceKey: `login-ip:${ip}` });
          throw new Error(`Demasiados intentos desde esta conexión. Intenta de nuevo en ${Math.ceil(ipRl.retryAfterSeconds / 60)} min.`);
        }

        let user;
        try {
          user = await prisma.user.findUnique({
            where: { email: credentials.email },
            include: { tenant: true, roleRef: true },
          });
        } catch (error) {
          // El mensaje de error llega a la pantalla de login: nunca exponer detalles internos
          console.error('Login DB error:', error);
          throw new Error('No se pudo iniciar sesión en este momento. Intenta de nuevo en unos minutos.');
        }

        // Usuarios eliminados (borrado logico) se tratan como inexistentes
        if (!user || user.deletedAt) {
          void logSecurityEvent({ type: 'LOGIN_UNKNOWN_EMAIL', email: loginEmail, headers: reqHeaders });
          return null;
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.password
        );

        if (!isPasswordValid) {
          void logSecurityEvent({ type: 'LOGIN_FAILED', tenantId: user.tenantId, userId: user.id, email: user.email, headers: reqHeaders });
          return null;
        }

        if (!user.isActive) {
          void logSecurityEvent({ type: 'LOGIN_DISABLED_USER', tenantId: user.tenantId, userId: user.id, email: user.email, headers: reqHeaders });
          throw new Error('Tu usuario está desactivado. Contacta al administrador de tu agencia.');
        }

        // Verificacion en dos pasos: la pantalla de login pide el codigo al ver TWO_FACTOR_REQUIRED
        if (user.totpEnabledAt) {
          const code = (credentials.code ?? '').trim();
          if (!code) throw new Error('TWO_FACTOR_REQUIRED');
          const check = checkSecondFactor(user, code);
          if (!check.ok) {
            void logSecurityEvent({ type: 'TWO_FACTOR_FAILED', tenantId: user.tenantId, userId: user.id, email: user.email, headers: reqHeaders });
            throw new Error('El código de verificación no es correcto.');
          }
          if (check.remainingRecovery) {
            await prisma.user.update({ where: { id: user.id }, data: { totpRecoveryCodes: check.remainingRecovery } });
          }
        }

        // Ultimo inicio de sesion (salud de la agencia en /admin); no detiene el login si falla
        void prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);

        const headers = (req?.headers ?? {}) as Record<string, string | undefined>;
        // Alguien entro con una cuenta del panel de la plataforma: aviso por correo
        if (isPlatformAdminEmail(user.email)) {
          void logSecurityEvent({ type: 'PLATFORM_ADMIN_LOGIN', tenantId: user.tenantId, userId: user.id, email: user.email, headers });
          void sendLoginAlert(user.email, headers['user-agent'], headers['x-forwarded-for']?.split(',')[0]?.trim());
        }

        // Registro de la sesion (equipo, navegador): se puede ver y cerrar desde Mi perfil
        const sid = await openUserSession(user.id, user.tenantId, headers);
        return { ...(await sessionUserFor(user)), sid };
      },
    }),
    // "Ver demo": entra a la agencia de demostracion (solo lectura) sin contraseña
    CredentialsProvider({
      id: 'demo',
      name: 'Demo',
      credentials: {},
      async authorize() {
        const user = await prisma.user.findFirst({
          where: { tenant: { isDemo: true }, deletedAt: null, isActive: true },
          include: { tenant: true, roleRef: true },
          orderBy: { createdAt: 'asc' },
        });
        if (!user) throw new Error('La demostración no está disponible por ahora.');
        return sessionUserFor(user);
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      // "Ver como la agencia" (soporte): se pide con update({ viewAs }) y se valida abajo
      if (trigger === 'update' && session && typeof session === 'object' && 'viewAs' in session) {
        const wanted = (session as { viewAs?: unknown }).viewAs;
        if (typeof wanted === 'string' && wanted.length <= 40) {
          token.viewAsRequest = wanted;
        } else {
          endViewAs(token);
        }
      }
      if (user) {
        token.id = user.id;
        token.tenantId = (user as any).tenantId;
        token.tenantName = (user as any).tenantName;
        token.role = (user as any).role;
        token.permissions = (user as any).permissions;
        token.ownDataOnly = (user as any).ownDataOnly;
        token.avatar = (user as any).avatar ?? null;
        token.accountBlocked = (user as any).accountBlocked ?? null;
        token.plan = (user as any).plan ?? null;
        token.platformAdmin = isPlatformAdminEmail(user.email);
        token.demo = (user as any).demo === true;
        token.platformOnly = (user as any).platformOnly === true;
        token.sv = (user as any).sv ?? 0;
        if ((user as any).sid) token.sid = (user as any).sid;
      } else if (token.id) {
        // Re-read permissions from the DB on every session check so role edits
        // take effect immediately instead of only after the next login.
        const sid = token.sid as string | undefined;
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          include: { roleRef: true, sessions: { where: { id: sid ?? '-' }, select: { revokedAt: true, lastSeenAt: true } } },
        });
        // Esta sesion se cerro desde otro equipo, vencio por inactividad o es una
        // sesion vieja (sin registro) de antes de "cerrar las demas sesiones"
        const row = dbUser?.sessions[0];
        const issuedAt = ((token.iat as number | undefined) ?? 0) * 1000;
        const sessionClosed = dbUser
          ? sid
            ? !row || Boolean(row.revokedAt) || Date.now() - row.lastSeenAt.getTime() > SESSION_IDLE_MS
            : Boolean(dbUser.sessionsResetAt && issuedAt && issuedAt < dbUser.sessionsResetAt.getTime())
          : false;
        if (row && !sessionClosed && Date.now() - row.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
          void prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
        }
        if (dbUser && (sessionClosed || dbUser.sessionVersion !== ((token.sv as number | undefined) ?? 0))) {
          // Cambio de contraseña o "cerrar sesion en todos lados": esta sesion ya no vale
          token.revoked = true;
          token.permissions = [];
          delete token.tenantId;
        } else if (!dbUser || dbUser.deletedAt || !dbUser.isActive) {
          // Desactivado o eliminado: se invalida la sesion sin esperar a que expire
          token.disabled = true;
          token.permissions = [];
          delete token.tenantId;
        } else {
          token.disabled = false;
          token.tenantId = dbUser.tenantId;
          // Nombre/correo pueden cambiar desde Mi perfil
          token.name = dbUser.name;
          token.email = dbUser.email;
          token.avatar = dbUser.avatar ?? null;
          token.role = dbUser.role;
          const gate = await planGate(dbUser.tenantId, resolvePermissions(dbUser));
          token.permissions = gate.permissions;
          token.accountBlocked = gate.accountBlocked;
          token.plan = gate.plan;
          token.platformAdmin = isPlatformAdminEmail(dbUser.email);
          token.ownDataOnly = dbUser.roleRef?.ownDataOnly ?? false;

          // Soporte viendo una agencia: solo admin de la plataforma con 2FA, con permiso
          // vigente de la agencia y maximo 2 horas por sesion. Todo en solo lectura (middleware).
          const wanted = (token.viewAsRequest ?? token.viewAs) as string | undefined;
          delete token.viewAsRequest;
          if (wanted) {
            const fresh = token.viewAs !== wanted;
            const since = fresh ? Date.now() : ((token.viewAsSince as number | undefined) ?? 0);
            const allowed = token.platformAdmin === true && Boolean(dbUser.totpEnabledAt) && wanted !== dbUser.tenantId && Date.now() - since < VIEW_AS_MAX_MS;
            const target = allowed
              ? await prisma.tenant.findFirst({ where: { id: wanted, isPlatform: false, supportAccessUntil: { gt: new Date() } }, select: { id: true, name: true } })
              : null;
            if (target) {
              if (fresh) token.homeTenantName = token.homeTenantName ?? token.tenantName;
              token.viewAs = target.id;
              token.viewAsName = target.name;
              token.viewAsSince = since;
              token.tenantId = target.id;
              token.tenantName = target.name;
              const viewGate = await planGate(target.id, resolvePermissionList([...ALL_MODULES]));
              token.permissions = viewGate.permissions;
              token.accountBlocked = viewGate.accountBlocked;
              token.plan = viewGate.plan;
              token.ownDataOnly = false;
            } else {
              endViewAs(token);
            }
          }
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).tenantId = token.tenantId;
        (session.user as any).tenantName = token.tenantName;
        (session.user as any).role = token.role;
        (session.user as any).permissions = token.permissions;
        (session.user as any).disabled = token.disabled ?? false;
        (session.user as any).ownDataOnly = token.ownDataOnly ?? false;
        (session.user as any).avatar = token.avatar ?? null;
        (session.user as any).accountBlocked = token.accountBlocked ?? null;
        (session.user as any).plan = token.plan ?? null;
        (session.user as any).platformAdmin = token.platformAdmin === true;
        (session.user as any).demo = token.demo === true;
        (session.user as any).platformOnly = token.platformOnly === true;
        (session.user as any).revoked = token.revoked === true;
        (session.user as any).sid = (token.sid as string | undefined) ?? null;
        (session.user as any).viewAs = (token.viewAs as string | undefined) ?? null;
        (session.user as any).viewAsName = (token.viewAsName as string | undefined) ?? null;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
  },
  session: {
    strategy: 'jwt',
  },
};
