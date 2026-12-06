import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { AdjustStockDto, CreatePurchaseOrderDto, ListMovementsQuery, ListPurchaseOrdersQuery, PurchaseItemDto, UpdatePurchaseOrderDto } from './inventory.dto';
import { Dec, fmt, round2 } from './money';
import { nextNumber } from './numbering';
import { applyStock } from './stock';

const PO_INCLUDE = {
  supplier: { select: { id: true, name: true } },
  items: { include: { product: { select: { id: true, name: true, sku: true, unit: true } } } },
} satisfies Prisma.PurchaseOrderInclude;

@Injectable()
export class InventoryService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /* -------------------------------- stock -------------------------------- */

  async summary(ctx: RequestCtx) {
    const products = await this.prisma.product.findMany({
      where: { companyId: ctx.companyId!, deletedAt: null, trackStock: true },
      select: { id: true, sku: true, name: true, unit: true, stockQty: true, reorderLevel: true, costPrice: true, active: true },
      orderBy: { name: 'asc' },
    });
    const low = products.filter((p) => p.active && p.stockQty.lte(p.reorderLevel));
    const value = products.reduce((t, p) => t.plus(round2(p.stockQty.mul(p.costPrice))), new Dec(0));
    return {
      trackedProducts: products.length,
      lowStockCount: low.length,
      stockValue: fmt(value),
      lowStock: low.map((p) => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit, stockQty: p.stockQty.toString(), reorderLevel: p.reorderLevel.toString() })),
    };
  }

  async movements(ctx: RequestCtx, q: ListMovementsQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where: Prisma.StockMovementWhereInput = { companyId: ctx.companyId!, ...(q.productId ? { productId: q.productId } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
        include: { product: { select: { id: true, name: true, sku: true, unit: true } } },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async adjust(ctx: RequestCtx, dto: AdjustStockDto) {
    const delta = new Dec(dto.quantity);
    if (delta.isZero()) throw new BadRequestException('Adjustment quantity cannot be zero');
    const product = await this.prisma.product.findFirst({ where: { id: dto.productId, companyId: ctx.companyId!, deletedAt: null } });
    if (!product) throw new NotFoundException('Product not found');
    if (!product.trackStock) throw new BadRequestException('Stock is not tracked for this product');
    const movement = await this.prisma.$transaction((tx) =>
      applyStock(tx, { companyId: ctx.companyId!, productId: product.id, type: 'ADJUSTMENT', delta, reason: dto.reason, userId: ctx.userId }),
    );
    await this.audit.log(ctx, 'adjust_stock', 'product', product.id, { quantity: dto.quantity, reason: dto.reason });
    return movement;
  }

  /* --------------------------- purchase orders --------------------------- */

  private async checkItems(ctx: RequestCtx, items: PurchaseItemDto[]) {
    const ids = [...new Set(items.map((i) => i.productId))];
    const found = await this.prisma.product.findMany({ where: { id: { in: ids }, companyId: ctx.companyId!, deletedAt: null }, select: { id: true } });
    if (found.length !== ids.length) throw new BadRequestException('One or more products were not found in this company');
    for (const i of items) if (new Dec(i.quantity).lte(0)) throw new BadRequestException('Quantities must be greater than zero');
  }

  private totalOf(items: PurchaseItemDto[]) {
    return items.reduce((t, i) => t.plus(round2(new Dec(i.quantity).mul(i.unitCost))), new Dec(0));
  }

  private async supplierOrFail(ctx: RequestCtx, id: string) {
    if (!(await this.prisma.supplier.findFirst({ where: { id, companyId: ctx.companyId!, deletedAt: null } }))) {
      throw new BadRequestException('Supplier not found in this company');
    }
  }

  async listPurchaseOrders(ctx: RequestCtx, q: ListPurchaseOrdersQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where: Prisma.PurchaseOrderWhereInput = { companyId: ctx.companyId!, ...(q.status ? { status: q.status } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { supplier: { select: { id: true, name: true } } } }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getPurchaseOrder(ctx: RequestCtx, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId! }, include: PO_INCLUDE });
    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  async createPurchaseOrder(ctx: RequestCtx, dto: CreatePurchaseOrderDto) {
    await this.supplierOrFail(ctx, dto.supplierId);
    await this.checkItems(ctx, dto.items);
    const po = await this.prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, ctx.companyId!, 'PO');
      return tx.purchaseOrder.create({
        data: {
          companyId: ctx.companyId!, number, supplierId: dto.supplierId, notes: dto.notes, expectedDate: dto.expectedDate,
          total: this.totalOf(dto.items),
          items: { create: dto.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost })) },
        },
        include: PO_INCLUDE,
      });
    });
    await this.audit.log(ctx, 'create', 'purchase_order', po.id, { number: po.number });
    return po;
  }

  private async draftOrFail(ctx: RequestCtx, id: string) {
    const po = await this.getPurchaseOrder(ctx, id);
    if (po.status !== 'DRAFT') throw new ConflictException('Only draft purchase orders can be edited');
    return po;
  }

  async updatePurchaseOrder(ctx: RequestCtx, id: string, dto: UpdatePurchaseOrderDto) {
    await this.draftOrFail(ctx, id);
    if (dto.supplierId) await this.supplierOrFail(ctx, dto.supplierId);
    if (dto.items) await this.checkItems(ctx, dto.items);
    const po = await this.prisma.$transaction(async (tx) => {
      if (dto.items) {
        await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderItem.createMany({ data: dto.items.map((i) => ({ purchaseOrderId: id, productId: i.productId, quantity: i.quantity, unitCost: i.unitCost })) });
      }
      return tx.purchaseOrder.update({
        where: { id },
        data: { supplierId: dto.supplierId, notes: dto.notes, expectedDate: dto.expectedDate, ...(dto.items ? { total: this.totalOf(dto.items) } : {}) },
        include: PO_INCLUDE,
      });
    });
    await this.audit.log(ctx, 'update', 'purchase_order', id);
    return po;
  }

  async deletePurchaseOrder(ctx: RequestCtx, id: string) {
    await this.draftOrFail(ctx, id);
    await this.prisma.purchaseOrder.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'purchase_order', id);
  }

  /** Approval step: the person with purchase:approve releases a draft to the supplier. */
  async order(ctx: RequestCtx, id: string) {
    await this.draftOrFail(ctx, id);
    const po = await this.prisma.purchaseOrder.update({ where: { id }, data: { status: 'ORDERED' }, include: PO_INCLUDE });
    await this.audit.log(ctx, 'order', 'purchase_order', id);
    return po;
  }

  async cancel(ctx: RequestCtx, id: string) {
    const po = await this.getPurchaseOrder(ctx, id);
    if (po.status !== 'DRAFT' && po.status !== 'ORDERED') throw new ConflictException('Only draft or ordered purchase orders can be cancelled');
    const updated = await this.prisma.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED' }, include: PO_INCLUDE });
    await this.audit.log(ctx, 'cancel', 'purchase_order', id);
    return updated;
  }

  async receive(ctx: RequestCtx, id: string) {
    const po = await this.getPurchaseOrder(ctx, id);
    if (po.status !== 'ORDERED') throw new ConflictException('Only ordered purchase orders can be received');
    const updated = await this.prisma.$transaction(async (tx) => {
      // Claim the order first so a double click cannot add stock twice.
      const claimed = await tx.purchaseOrder.updateMany({ where: { id, status: 'ORDERED' }, data: { status: 'RECEIVED', receivedAt: new Date() } });
      if (claimed.count === 0) throw new ConflictException('Purchase order was already received');
      for (const item of po.items) {
        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        if (product.trackStock) {
          await applyStock(tx, { companyId: ctx.companyId!, productId: item.productId, type: 'IN', delta: item.quantity, reason: `Received ${po.number}`, refType: 'purchase_order', refId: id, userId: ctx.userId });
        }
        await tx.product.update({ where: { id: item.productId }, data: { costPrice: item.unitCost } });
      }
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: PO_INCLUDE });
    });
    await this.audit.log(ctx, 'receive', 'purchase_order', id, { number: po.number });
    return updated;
  }
}
