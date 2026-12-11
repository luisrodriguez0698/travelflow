import { ChatApp } from '@/components/chat/chat-app';

export const metadata = { title: 'Chat · NIIX' };

export default function ChatPage() {
  return (
    <div className="flex h-[calc(100dvh-9.5rem)] min-h-[420px] flex-col gap-3 lg:h-[calc(100dvh-8rem)]">
      <div>
        <h1 className="text-2xl font-bold">Chat</h1>
        <p className="text-sm text-muted-foreground">Platica con tu equipo y con soporte de NIIX en tiempo real.</p>
      </div>
      <div className="min-h-0 flex-1">
        <ChatApp />
      </div>
    </div>
  );
}
