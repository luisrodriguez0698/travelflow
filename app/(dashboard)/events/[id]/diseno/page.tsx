'use client';

import { useParams } from 'next/navigation';
import { DesignEditor } from '@/components/events/design-editor';

/** Diseño propio de la invitacion (solo para este evento). */
export default function EventDesignPage() {
  const params = useParams();
  return <DesignEditor eventId={params?.id as string} />;
}
