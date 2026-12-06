import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { CategoryDto, CreateProductDto, CreateSupplierDto, ListProductsQuery, UpdateProductDto, UpdateSupplierDto } from './catalog.dto';
import { Dec } from './money';
import { applyStock } from './stock';

const PRODUCT_INCLUDE = { category: { select: { id: true, name: true } } } as const;

@Injectable()
export class CatalogService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /* ------------------------------- products ------------------------------- */

  async listProducts(ctx: RequestCtx, q: ListProductsQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where: Prisma.ProductWhereInput = { companyId: ctx.companyId!, deletedAt: null };
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.type) where.type = q.type;
    if (q.active) where.active = q.active === 'true';
    if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { sku: { contains: q.q, mode: 'insensitive' } }];
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, orderBy: { name: 'asc' }, skip: (page - 1) * pageSize, take: pageSize, include: PRODUCT_INCLUDE }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getProduct(ctx: RequestCtx, id: string) {
    const p = await this.prisma.product.findFirst({ where: { id, companyId: ctx.companyId!, deletedAt: null }, include: PRODUCT_INCLUDE });
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  private async assertCategory(ctx: RequestCtx, categoryId?: string) {
    if (categoryId && !(await this.prisma.productCategory.findFirst({ where: { id: categoryId, companyId: ctx.companyId! } }))) {
      throw new BadRequestException('Category not found in this company');
    }
  }

  async createProduct(ctx: RequestCtx, dto: CreateProductDto) {
    const { openingStock, ...data } = dto;
    await this.assertCategory(ctx, dto.categoryId);
    if (await this.prisma.product.findUnique({ where: { companyId_sku: { companyId: ctx.companyId!, sku: dto.sku } } })) {
      throw new ConflictException('A product with this SKU already exists');
    }
    const trackStock = (dto.type ?? 'PRODUCT') === 'PRODUCT' ? (dto.trackStock ?? true) : false;
    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({ data: { ...data, trackStock, companyId: ctx.companyId! }, include: PRODUCT_INCLUDE });
      if (openingStock && new Dec(openingStock).gt(0) && trackStock) {
        await applyStock(tx, { companyId: ctx.companyId!, productId: created.id, type: 'IN', delta: new Dec(openingStock), reason: 'Opening stock', userId: ctx.userId });
      }
      return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: PRODUCT_INCLUDE });
    });
    await this.audit.log(ctx, 'create', 'product', product.id);
    return product;
  }

  async updateProduct(ctx: RequestCtx, id: string, dto: UpdateProductDto) {
    const existing = await this.getProduct(ctx, id);
    await this.assertCategory(ctx, dto.categoryId);
    if (dto.sku && dto.sku !== existing.sku && (await this.prisma.product.findUnique({ where: { companyId_sku: { companyId: ctx.companyId!, sku: dto.sku } } }))) {
      throw new ConflictException('A product with this SKU already exists');
    }
    const product = await this.prisma.product.update({ where: { id }, data: dto, include: PRODUCT_INCLUDE });
    await this.audit.log(ctx, 'update', 'product', id, { ...dto });
    return product;
  }

  async removeProduct(ctx: RequestCtx, id: string) {
    const p = await this.getProduct(ctx, id);
    // Free the SKU for reuse while keeping the row for historical documents.
    await this.prisma.product.update({ where: { id }, data: { deletedAt: new Date(), active: false, sku: `${p.sku}~deleted~${id.slice(0, 8)}` } });
    await this.audit.log(ctx, 'delete', 'product', id);
  }

  /* ------------------------------ categories ------------------------------ */

  listCategories(ctx: RequestCtx) {
    return this.prisma.productCategory.findMany({ where: { companyId: ctx.companyId! }, orderBy: { name: 'asc' } });
  }

  async createCategory(ctx: RequestCtx, dto: CategoryDto) {
    try {
      const c = await this.prisma.productCategory.create({ data: { companyId: ctx.companyId!, name: dto.name } });
      await this.audit.log(ctx, 'create', 'product_category', c.id);
      return c;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Category already exists');
      throw e;
    }
  }

  async removeCategory(ctx: RequestCtx, id: string) {
    const cat = await this.prisma.productCategory.findFirst({ where: { id, companyId: ctx.companyId! } });
    if (!cat) throw new NotFoundException('Category not found');
    await this.prisma.$transaction([
      this.prisma.product.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
      this.prisma.productCategory.delete({ where: { id } }),
    ]);
    await this.audit.log(ctx, 'delete', 'product_category', id);
  }

  /* ------------------------------- suppliers ------------------------------ */

  listSuppliers(ctx: RequestCtx, q?: string) {
    return this.prisma.supplier.findMany({
      where: { companyId: ctx.companyId!, deletedAt: null, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
      orderBy: { name: 'asc' },
    });
  }

  async getSupplier(ctx: RequestCtx, id: string) {
    const s = await this.prisma.supplier.findFirst({ where: { id, companyId: ctx.companyId!, deletedAt: null } });
    if (!s) throw new NotFoundException('Supplier not found');
    return s;
  }

  async createSupplier(ctx: RequestCtx, dto: CreateSupplierDto) {
    const s = await this.prisma.supplier.create({ data: { ...dto, email: dto.email?.toLowerCase(), companyId: ctx.companyId! } });
    await this.audit.log(ctx, 'create', 'supplier', s.id);
    return s;
  }

  async updateSupplier(ctx: RequestCtx, id: string, dto: UpdateSupplierDto) {
    await this.getSupplier(ctx, id);
    const s = await this.prisma.supplier.update({ where: { id }, data: { ...dto, ...(dto.email ? { email: dto.email.toLowerCase() } : {}) } });
    await this.audit.log(ctx, 'update', 'supplier', id, { ...dto });
    return s;
  }

  async removeSupplier(ctx: RequestCtx, id: string) {
    await this.getSupplier(ctx, id);
    await this.prisma.supplier.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log(ctx, 'delete', 'supplier', id);
  }
}
