import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Atomically changes a product's stock and records the movement. `delta` is signed.
 * The increment is done in the database, so concurrent invoices cannot oversell:
 * if the resulting balance is negative the surrounding transaction is rolled back.
 */
export async function applyStock(
  tx: Tx,
  p: { companyId: string; productId: string; type: 'IN' | 'OUT' | 'ADJUSTMENT'; delta: Prisma.Decimal; reason?: string; refType?: string; refId?: string; userId?: string },
) {
  const product = await tx.product.update({
    where: { id: p.productId },
    data: { stockQty: { increment: p.delta } },
    select: { name: true, stockQty: true, trackStock: true },
  });
  if (product.stockQty.lt(0)) {
    throw new BadRequestException(`Insufficient stock for "${product.name}" (would go to ${product.stockQty.toString()})`);
  }
  return tx.stockMovement.create({
    data: {
      companyId: p.companyId, productId: p.productId, type: p.type, quantity: p.delta, balanceAfter: product.stockQty,
      reason: p.reason ?? null, refType: p.refType ?? null, refId: p.refId ?? null, userId: p.userId ?? null,
    },
  });
}
