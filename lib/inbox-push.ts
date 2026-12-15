import { prisma } from './prisma';
import { mentionableUsers } from './inbox-notes';
import { CHANNELS, type Channel } from './inbox-shared';

// Aviso al celular/PC cuando un cliente escribe en la Bandeja.
// Para no abrumar: un aviso por chat que se va reemplazando (mismo tag) y, si el
// cliente manda varios seguidos, uno solo con el resumen cada PUSH_GAP.
// Llega a quien puede ver el chat y lo pidio en "Que me avisa" (todos / mis chats / ninguno).

const PUSH_GAP = 45_000;

type State = { last: number; timer?: ReturnType<typeof setTimeout>; text: string; count: number };
const pending = new Map<string, State>();

// Limpieza: estados viejos sin aviso pendiente
setInterval(() => {
  const now = Date.now();
  for (const [k, s] of pending) if (!s.timer && now - s.last > 10 * 60_000) pending.delete(k);
}, 5 * 60_000).unref?.();

interface Conv {
  id: string;
  tenantId: string;
  assignedUserId: string | null;
  sharedWith: string[];
}

export async function pushInboxMessage(
  conv: Conv,
  connection: { ownerUserId: string | null; visibility: string; channel: string },
  from: string,
  preview: string,
  skipUserIds: string[] = []
): Promise<void> {
  const viewers = await mentionableUsers({ ...conv, connection });
  // "Mis chats": el asignado; sin asignado, el dueño del numero; sin ninguno de los dos, todos los que lo ven
  const responsible = conv.assignedUserId ?? connection.ownerUserId;
  const channel = CHANNELS[connection.channel as Channel]?.label ?? 'Bandeja';
  const now = Date.now();

  for (const u of viewers) {
    if (skipUserIds.includes(u.id)) continue;
    const mine = !responsible || responsible === u.id;
    const key = `${u.id}:${conv.id}`;
    const st = pending.get(key) ?? { last: 0, text: '', count: 0 };
    st.text = preview;
    st.count += 1;
    pending.set(key, st);

    const send = async () => {
      st.last = Date.now();
      st.timer = undefined;
      const count = st.count;
      st.count = 0;
      // Si alguien ya abrio el chat mientras tanto, no hace falta avisar
      const fresh = await prisma.inboxConversation.findUnique({ where: { id: conv.id }, select: { unread: true } });
      if (!fresh || fresh.unread === 0) return;
      const { sendPushToUser } = await import('./push');
      await sendPushToUser(
        u.id,
        {
          title: `${from} · ${channel}`,
          body: count > 1 ? `${count} mensajes nuevos · ${st.text}` : st.text,
          url: `/bandeja?c=${conv.id}`,
          tag: `inbox-${conv.id}`,
        },
        'inbox',
        { mine }
      );
    };

    if (now - st.last > PUSH_GAP) void send().catch((error) => console.error('Inbox push failed', error));
    else if (!st.timer) st.timer = setTimeout(() => void send().catch((error) => console.error('Inbox push failed', error)), PUSH_GAP - (now - st.last));
  }
}
