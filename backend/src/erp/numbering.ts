import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/** Next gapless number per company, document kind and calendar year, e.g. INV-2026-0001. */
export async function nextNumber(tx: Tx, companyId: string, kind: 'INV' | 'QT' | 'PO', at = new Date()) {
  const year = at.getFullYear();
  const row = await tx.documentCounter.upsert({
    where: { companyId_kind_year: { companyId, kind, year } },
    create: { companyId, kind, year, next: 2 },
    update: { next: { increment: 1 } },
  });
  return `${kind}-${year}-${String(row.next - 1).padStart(4, '0')}`;
}
