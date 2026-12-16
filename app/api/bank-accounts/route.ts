import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse, deniedMessage } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { encrypt } from '@/lib/encryption';
import { decryptAccountFields as decryptAccount, parseBankExtras } from '@/lib/bank-fields';
import { canUseAccount } from '@/lib/cash-shared';

export const dynamic = 'force-dynamic';

/** Modulos que registran cobros/pagos y necesitan elegir una cuenta */
const PAYMENT_MODULES = ['bancos', 'ventas', 'cotizaciones', 'proveedores', 'rifas'];


async function creatorNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  if (!unique.length) return {} as Record<string, string>;
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  return Object.fromEntries(users.map((u) => [u.id, u.name || u.email || 'Usuario']));
}

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess(PAYMENT_MODULES);
    const fullAccess = access.can('bancos');
    const { searchParams } = new URL(request.url);
    const all = searchParams.get('all');
    // Cajas de efectivo: la persona ve la suya marcada y no puede cobrar en la de otro
    const who = { userId: access.userId, manager: access.can('bancos', 'edit') };
    const cashFlags = (a: { kind: string; ownerUserId: string | null }) => ({ mine: a.ownerUserId === access.userId, usable: canUseAccount(a, who) });
    // status: 'active' (default) | 'archived' | 'all'
    const status = fullAccess ? searchParams.get('status') || 'active' : 'active';
    const statusWhere = status === 'all' ? {} : { isActive: status === 'archived' ? false : true };

    // Sin el modulo Bancos: solo la lista para elegir cuenta al cobrar/pagar
    // (sus cuentas + compartidas, activas, sin numero de cuenta)
    if (!fullAccess) {
      if (all !== 'true') return NextResponse.json({ error: deniedMessage(['bancos'], 'view') }, { status: 403 });
      const accounts = await prisma.bankAccount.findMany({
        where: { ...access.bankScope, isActive: true },
        orderBy: { referenceName: 'asc' },
        select: { id: true, referenceName: true, bankName: true, accountType: true, currentBalance: true, shared: true, isActive: true, kind: true, ownerUserId: true },
      });
      // Sin Bancos: las cajas de otras personas ni se listan
      return NextResponse.json(accounts.filter((a) => canUseAccount(a, who)).map((a) => ({ ...a, ...cashFlags(a) })));
    }

    if (all === 'true') {
      const allAccounts = await prisma.bankAccount.findMany({
        where: { ...access.bankScope, ...statusWhere },
        orderBy: { referenceName: 'asc' },
      });
      const names = await creatorNames(allAccounts.map((a) => a.createdBy));
      return NextResponse.json(
        allAccounts.map((a) => ({
          ...a,
          ...decryptAccount(a),
          ...cashFlags(a),
          creatorName: a.createdBy ? names[a.createdBy] || null : null,
          canManage: !access.ownOnly || a.createdBy === access.userId,
        }))
      );
    }

    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const search = searchParams.get('search') || '';
    const skip = (page - 1) * limit;

    const where: any = { ...access.bankScope, ...statusWhere };
    if (search) {
      // accountNumber is encrypted so cannot be searched with contains
      where.OR = [
        { referenceName: { contains: search, mode: 'insensitive' } },
        { bankName: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [accounts, total] = await Promise.all([
      prisma.bankAccount.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.bankAccount.count({ where }),
    ]);

    const names = await creatorNames(accounts.map((a) => a.createdBy));

    return NextResponse.json({
      data: accounts.map((a) => ({
        ...a,
        ...decryptAccount(a),
        ...cashFlags(a),
        creatorName: a.createdBy ? names[a.createdBy] || null : null,
        canManage: !access.ownOnly || a.createdBy === access.userId,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching bank accounts:', error);
    return NextResponse.json({ error: 'Error fetching bank accounts' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess('bancos', 'create');
    const body = await request.json();

    if (!body.bankName || !body.accountNumber || !body.accountType || !body.referenceName) {
      return NextResponse.json({ error: 'Campos requeridos: banco, número de cuenta, tipo y nombre de referencia' }, { status: 400 });
    }

    const extras = parseBankExtras(body);
    if ('error' in extras) return NextResponse.json({ error: extras.error }, { status: 400 });

    const initialBalance = parseFloat(body.initialBalance) || 0;

    const account = await prisma.bankAccount.create({
      data: {
        tenantId: access.tenantId,
        bankName: body.bankName,
        accountNumber: encrypt(body.accountNumber),
        cardNumber: extras.cardNumber ? encrypt(extras.cardNumber) : null,
        clabe: extras.clabe ? encrypt(extras.clabe) : null,
        accountType: body.accountType,
        referenceName: body.referenceName,
        initialBalance,
        currentBalance: initialBalance,
        shared: body.shared === true,
        showToClients: body.showToClients === true,
        createdBy: access.userId,
      },
    });

    return NextResponse.json({ ...account, ...decryptAccount(account) }, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating bank account:', error);
    return NextResponse.json({ error: 'Error creating bank account' }, { status: 500 });
  }
}
