import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteAutomation, saveAutomation, setAutomationEnabled } from '@/lib/campaign-automations';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { automationInputSchema } from '@/lib/automations-shared';

export const dynamic = 'force-dynamic';

const toggleSchema = z.object({ enabled: z.boolean() });

// Cambiar todo (cuerpo completo) o solo prender / apagar ({ enabled })
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await campaignAccess('edit');
    const body = await request.json().catch(() => null);
    if (body && Object.keys(body).length === 1 && 'enabled' in body) {
      await setAutomationEnabled(access, params.id, toggleSchema.parse(body).enabled);
    } else {
      await saveAutomation(access, automationInputSchema.parse(body), params.id);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo guardar la automática');
  }
}

export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await campaignAccess('edit');
    await deleteAutomation(access, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo borrar la automática');
  }
}
