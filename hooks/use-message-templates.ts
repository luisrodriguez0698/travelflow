'use client';

import { useEffect, useState } from 'react';
import { MESSAGE_TEMPLATES, defaultBodies, renderTemplate, type TemplateBodies, type TemplateKey, type TemplateValues } from '@/lib/message-templates';

// Plantillas de WhatsApp de la agencia (una sola consulta por pagina).

export interface MessageTemplatesData {
  bodies: TemplateBodies;
  custom: TemplateKey[];
  agentName: string;
  agencyName: string;
  canEdit: boolean;
}

let cache: Promise<MessageTemplatesData | null> | null = null;

function fetchTemplates() {
  cache ??= fetch('/api/message-templates')
    .then((r) => (r.ok ? (r.json() as Promise<MessageTemplatesData>) : null))
    .catch(() => null)
    .then((d) => {
      if (!d) cache = null; // reintentar la proxima vez
      return d;
    });
  return cache;
}

/** Olvida lo guardado (despues de editar una plantilla). */
export function invalidateMessageTemplates() {
  cache = null;
}

export function useMessageTemplates() {
  const [data, setData] = useState<MessageTemplatesData | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTemplates().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);

  /** Mensaje listo (mientras carga usa el texto del sistema) */
  const fill = (key: TemplateKey, vars: TemplateValues) =>
    renderTemplate((data?.bodies ?? defaultBodies())[key] ?? MESSAGE_TEMPLATES[key].body, {
      agente: data?.agentName,
      agencia: data?.agencyName,
      ...vars,
    });

  return { data, fill };
}

/** Registra que se mando un seguimiento (y lo anota en el prospecto ligado). */
export function recordFollowUp(key: TemplateKey, refId: string) {
  return fetch('/api/follow-ups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, refId }),
    keepalive: true,
  }).catch(() => null);
}
