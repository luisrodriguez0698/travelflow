import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { saleRemovalPreview } from '@/lib/sale-removal';

export const dynamic = 'force-dynamic';

/** Que dinero se anula si se elimina la venta (para confirmar antes). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await requireAccess('ventas', 'delete');
    const { id } = await params;
    const preview = await saleRemovalPreview(id, access);
    if (!preview) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    return NextResponse.json(preview);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading sale removal preview:', error);
    return NextResponse.json({ error: 'No se pudo revisar la venta' }, { status: 500 });
  }
}
