import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { chatErrorResponse, chatUser, createReminder, listReminders, loadConversation, setReminderDone } from '@/lib/chat';
import { REMINDER_MAX_LENGTH } from '@/lib/chat-shared';

export const dynamic = 'force-dynamic';

const handle = (error: unknown, label: string) => {
  const chatError = chatErrorResponse(error);
  if (chatError) return chatError;
  console.error(`Chat reminders ${label} error:`, error);
  return NextResponse.json({ error: 'No se pudo completar' }, { status: 500 });
};

/** Recordatorios pendientes: los mios y los que deje a otros. */
export async function GET() {
  try {
    const user = await chatUser();
    return NextResponse.json({ reminders: await listReminders(user) });
  } catch (error) {
    return handle(error, 'list');
  }
}

const createSchema = z.object({
  conversationId: z.string().max(40),
  messageId: z.string().max(40).nullable().optional(),
  assigneeId: z.string().max(40),
  text: z.string().trim().min(1).max(REMINDER_MAX_LENGTH),
  dueAt: z.string().datetime(),
});

/** Crear un recordatorio desde un mensaje. */
export async function POST(request: NextRequest) {
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-reminder:${user.id}`, 20, 60_000).allowed) return NextResponse.json({ error: 'Más despacio' }, { status: 429 });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Revisa el texto y la fecha del recordatorio' }, { status: 400 });
    const { conversationId, messageId, assigneeId, text, dueAt } = parsed.data;
    const conv = await loadConversation(conversationId, user);
    const reminder = await createReminder(conv, user, { messageId: messageId ?? null, assigneeId, text, dueAt: new Date(dueAt) });
    return NextResponse.json({ reminder });
  } catch (error) {
    return handle(error, 'create');
  }
}

const doneSchema = z.object({ id: z.string().max(40), done: z.boolean() });

/** Marcar como hecho (o regresarlo a pendiente). */
export async function PATCH(request: NextRequest) {
  try {
    const user = await chatUser();
    const parsed = doneSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    await setReminderDone(user, parsed.data.id, parsed.data.done);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handle(error, 'done');
  }
}
