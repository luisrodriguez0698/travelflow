import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canSupervise, conversationScope, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { listTags } from '@/lib/inbox-tags';
import { isChannel, type Channel } from '@/lib/inbox-shared';
import { delta, median, responseSamples, type MetricMessage } from '@/lib/inbox-metrics-core';
import { getInboxSettings } from '@/lib/inbox-settings';
import { businessMinutes } from '@/lib/inbox-hours';

export const dynamic = 'force-dynamic';

const PERIODS = [7, 30, 90] as const;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Metricas de la bandeja del periodo (7/30/90 dias) contra el periodo anterior:
 * chats nuevos, tiempo de primera respuesta, ventas que salieron de un chat y
 * desglose por asesor, canal y etiqueta. Quien supervisa ve a todo el equipo;
 * los demas, solo lo suyo.
 */
export async function GET(request: NextRequest) {
  try {
    const access = await inboxAccess();
    const supervisor = canSupervise(access);
    const raw = Number(request.nextUrl.searchParams.get('days'));
    const days = (PERIODS as readonly number[]).includes(raw) ? raw : 30;
    const now = new Date();
    const start = new Date(now.getTime() - days * DAY);
    const prevStart = new Date(start.getTime() - days * DAY);
    const inPeriod = (d: Date) => d >= start;

    const convs = await prisma.inboxConversation.findMany({
      where: { AND: [conversationScope(access), { OR: [{ createdAt: { gte: prevStart } }, { lastMessageAt: { gte: prevStart } }] }] },
      select: {
        id: true,
        createdAt: true,
        leadId: true,
        assignedUserId: true,
        lastDirection: true,
        lastInboundAt: true,
        status: true,
        tags: true,
        connection: { select: { channel: true, status: true } },
        contact: { select: { clientId: true } },
        lead: { select: { clientId: true } },
      },
      take: 5000,
    });
    const convIds = convs.map((c) => c.id);

    const [messages, names, tagList, settings] = await Promise.all([
      convIds.length
        ? prisma.inboxMessage.findMany({
            where: { conversationId: { in: convIds }, createdAt: { gte: prevStart }, direction: { in: ['IN', 'OUT'] } },
            select: { conversationId: true, direction: true, sender: true, userId: true, createdAt: true },
            orderBy: [{ conversationId: 'asc' }, { createdAt: 'asc' }],
            take: 80_000,
          })
        : Promise.resolve([] as MetricMessage[]),
      userNames(access.tenantId),
      listTags(access.tenantId),
      getInboxSettings(access.tenantId),
    ]);

    // ── Ventas que salieron de un chat (por prospecto o cliente ligado) ──
    const canSales = access.can('ventas');
    const leadToConv = new Map<string, (typeof convs)[number]>();
    const clientToConv = new Map<string, (typeof convs)[number]>();
    for (const c of convs) {
      if (c.leadId) leadToConv.set(c.leadId, c);
      const clientId = c.contact.clientId ?? c.lead?.clientId;
      if (clientId && !clientToConv.has(clientId)) clientToConv.set(clientId, c);
    }
    const sales = canSales && convs.length
      ? await prisma.booking.findMany({
          where: {
            ...access.bookingScope,
            type: 'SALE',
            status: { not: 'CANCELLED' },
            createdAt: { gte: prevStart },
            OR: [{ leadId: { in: [...leadToConv.keys()] } }, { clientId: { in: [...clientToConv.keys()] } }],
          },
          select: { id: true, leadId: true, clientId: true, totalPrice: true, createdAt: true, createdBy: true },
          take: 5000,
        })
      : [];
    type Sale = { convId: string; userId: string | null; amount: number; at: Date };
    const chatSales: Sale[] = [];
    for (const b of sales) {
      const conv = (b.leadId && leadToConv.get(b.leadId)) || clientToConv.get(b.clientId);
      // Solo cuenta si la venta fue despues de que empezo el chat
      if (!conv || b.createdAt < conv.createdAt) continue;
      chatSales.push({ convId: conv.id, userId: conv.assignedUserId ?? b.createdBy, amount: b.totalPrice, at: b.createdAt });
    }

    // ── Respuestas ──
    // Con horario de atencion activo solo cuenta el tiempo habil (la noche y los dias cerrados no)
    const businessHours = settings.hoursEnabled;
    const samples = responseSamples(messages).map((s) =>
      businessHours ? { ...s, minutes: businessMinutes(settings.hours, settings.timezone, s.waitingSince, new Date(s.waitingSince.getTime() + s.minutes * 60_000)) } : s
    );
    const cur = samples.filter((s) => inPeriod(s.waitingSince));
    const prev = samples.filter((s) => !inPeriod(s.waitingSince));

    const newChats = convs.filter((c) => inPeriod(c.createdAt));
    const prevNewChats = convs.filter((c) => !inPeriod(c.createdAt) && c.createdAt >= prevStart);
    const curSales = chatSales.filter((s) => inPeriod(s.at));
    const prevSales = chatSales.filter((s) => !inPeriod(s.at));
    const sum = (list: Sale[]) => list.reduce((a, s) => a + s.amount, 0);
    const convertedNew = new Set(curSales.map((s) => s.convId));
    const conversion = newChats.length ? Math.round((newChats.filter((c) => convertedNew.has(c.id)).length / newChats.length) * 100) : null;
    const prevConverted = new Set(prevSales.map((s) => s.convId));
    const prevConversion = prevNewChats.length ? Math.round((prevNewChats.filter((c) => prevConverted.has(c.id)).length / prevNewChats.length) * 100) : null;

    // Esperando respuesta ahora mismo (chats abiertos de canales activos)
    const waitingNow = convs.filter((c) => c.status === 'OPEN' && c.connection.status !== 'DISCONNECTED' && c.lastDirection === 'IN' && c.lastInboundAt);
    const waitingOver1h = waitingNow.filter((c) => now.getTime() - c.lastInboundAt!.getTime() > 60 * 60_000).length;

    const firstResponse = median(cur.map((s) => s.minutes));
    const prevFirstResponse = median(prev.map((s) => s.minutes));
    const within15 = cur.length ? Math.round((cur.filter((s) => s.minutes <= 15).length / cur.length) * 100) : null;

    // ── Por asesor ──
    const team = new Map<string, { chats: Set<string>; sent: number; minutes: number[]; sales: number; amount: number; waiting: number }>();
    const row = (id: string) => {
      let r = team.get(id);
      if (!r) team.set(id, (r = { chats: new Set(), sent: 0, minutes: [], sales: 0, amount: 0, waiting: 0 }));
      return r;
    };
    for (const m of messages) {
      if (m.direction !== 'OUT' || m.sender !== 'USER' || !m.userId || !inPeriod(m.createdAt)) continue;
      const r = row(m.userId);
      r.sent++;
      r.chats.add(m.conversationId);
    }
    for (const s of cur) if (s.userId) row(s.userId).minutes.push(s.minutes);
    for (const s of curSales) {
      if (!s.userId) continue;
      const r = row(s.userId);
      r.sales++;
      r.amount += s.amount;
    }
    for (const c of waitingNow) if (c.assignedUserId) row(c.assignedUserId).waiting++;
    const advisors = [...team.entries()]
      .filter(([id]) => supervisor || id === access.userId)
      .map(([id, r]) => ({
        id,
        name: names.get(id) ?? 'Usuario',
        chats: r.chats.size,
        sent: r.sent,
        firstResponse: median(r.minutes),
        sales: r.sales,
        amount: canSales ? r.amount : null,
        waiting: r.waiting,
      }))
      .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0) || b.chats - a.chats);

    // ── Por canal y por etiqueta ──
    const channels = new Map<Channel, { chats: number; sales: number; amount: number }>();
    const convById = new Map(convs.map((c) => [c.id, c]));
    for (const c of newChats) {
      const ch = (isChannel(c.connection.channel) ? c.connection.channel : 'WHATSAPP') as Channel;
      const r = channels.get(ch) ?? { chats: 0, sales: 0, amount: 0 };
      r.chats++;
      channels.set(ch, r);
    }
    for (const s of curSales) {
      const c = convById.get(s.convId);
      if (!c) continue;
      const ch = (isChannel(c.connection.channel) ? c.connection.channel : 'WHATSAPP') as Channel;
      const r = channels.get(ch) ?? { chats: 0, sales: 0, amount: 0 };
      r.sales++;
      r.amount += s.amount;
      channels.set(ch, r);
    }
    const activeIds = new Set(newChats.map((c) => c.id));
    for (const m of messages) if (inPeriod(m.createdAt)) activeIds.add(m.conversationId);
    const tags = tagList
      .map((t) => {
        const withTag = convs.filter((c) => activeIds.has(c.id) && c.tags.includes(t.id));
        const ids = new Set(withTag.map((c) => c.id));
        const tagSales = curSales.filter((s) => ids.has(s.convId));
        return { id: t.id, name: t.name, color: t.color, chats: withTag.length, sales: tagSales.length, amount: canSales ? sum(tagSales) : null };
      })
      .filter((t) => t.chats > 0)
      .sort((a, b) => b.chats - a.chats);

    return NextResponse.json({
      days,
      businessHours,
      supervisor,
      canSales,
      totals: {
        newChats: newChats.length,
        newChatsDelta: delta(newChats.length, prevNewChats.length),
        firstResponse,
        firstResponseDelta: delta(firstResponse, prevFirstResponse),
        within15,
        sales: canSales ? curSales.length : null,
        salesAmount: canSales ? sum(curSales) : null,
        salesAmountDelta: canSales ? delta(sum(curSales), sum(prevSales)) : null,
        conversion,
        conversionDelta: conversion !== null && prevConversion !== null ? conversion - prevConversion : null,
        waitingNow: waitingNow.length,
        waitingOver1h,
      },
      advisors,
      channels: [...channels.entries()].map(([channel, r]) => ({ channel, chats: r.chats, sales: r.sales, amount: canSales ? r.amount : null })).sort((a, b) => b.chats - a.chats),
      tags,
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron calcular las métricas');
  }
}
