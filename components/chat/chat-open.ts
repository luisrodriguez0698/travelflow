// Abrir el chat desde cualquier pantalla sin descargar el chat completo
// (components/chat/chat-app.tsx se carga hasta que se abre).

export type ChatSelection = { kind: 'SUPPORT' } | { kind: 'TEAM' } | { kind: 'DIRECT'; userId: string };

export const OPEN_CHAT_EVENT = 'tf:open-chat';

/** Abre la burbuja del chat (opcional: en una conversacion). */
export const openChat = (target?: ChatSelection) =>
  window.dispatchEvent(new CustomEvent<ChatSelection | undefined>(OPEN_CHAT_EVENT, { detail: target }));
