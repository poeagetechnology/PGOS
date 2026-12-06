import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { toCsv } from '../common/util';
import { NotificationsService } from '../notifications/notifications.service';
import { Dec, LineInput, computeLines, fmt, gstSplit, gstTypeFor, lineData } from './money';
import { nextNumber } from './numbering';
import { applyStock } from './stock';
import {
  ConvertDto, CreateInvoiceDto, CreateQuotationDto, LineDto, ListInvoicesQuery, ListQuotationsQuery, RecordPaymentDto, UpdateInvoiceDto, UpdateQuotationDto,
} from './sales-docs.dto';

const CUSTOMER_SELECT = { select: { id: true, name: true, businessName: true, gstin: true, stateCode: true, address: true, email: true, phone: true } } as const;
const QUOTATION_INCLUDE = { customer: CUSTOMER_SELECT, items: { orderBy: { position: 'asc' } } } satisfies Prisma.QuotationInclude;
const INVOICE_INCLUDE = {
  customer: CUSTOMER_SELECT,
  items: { orderBy: { position: 'asc' } },
  payments: { orderBy: { paidAt: 'asc' } },
} satisfies Prisma.InvoiceInclude;

type InvoiceFull = Prisma.InvoiceGetPayload<{ include: typeof INVOICE_INCLUDE }>;

@Injectable()
export class SalesDocsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
  ) {}

  /* ------------------------------- shared -------------------------------- */

  private async customerOrFail(ctx: RequestCtx, id: string) {
    const c = await this.prisma.customer.findFirst({ where: { id, companyId: ctx.companyId!, deletedAt: null } });
    if (!c) throw new BadRequestException('Customer not found in this company');
    return c;
  }

  /** Fills description / HSN / tax rate from the catalogue when a product is referenced. */
  private async resolveLines(ctx: RequestCtx, items: LineDto[]) {
    const ids = [...new Set(items.map((i) => i.productId).filter((x): x is string => !!x))];
    const products = await this.prisma.product.findMany({ where: { id: { in: ids }, companyId: ctx.companyId!, deletedAt: null } });
    if (products.length !== ids.length) throw new BadRequestException('One or more products were not found in this company');
    const byId = new Map(products.map((p) => [p.id, p]));
    const inputs: LineInput[] = items.map((i) => {
      const p = i.productId ? byId.get(i.productId) : undefined;
      return { ...i, hsnCode: i.hsnCode ?? p?.hsnCode ?? null, taxRate: i.taxRate ?? p?.taxRate.toString() ?? '0' };
    });
    return computeLines(inputs);
  }

  private async gstTypeFor(ctx: RequestCtx, customer: { stateCode: string | null; gstin: string | null }) {
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId! }, select: { stateCode: true, gstin: true } });
    return gstTypeFor(company, customer);
  }

  private canSeeAllQuotations = (ctx: RequestCtx) => ctx.permissions.has('quotation:approve');

  /* ------------------------------ quotations ----------------------------- */

  private shapeQuotation<T extends { taxTotal: Prisma.Decimal; gstType: 'UNSPECIFIED' | 'INTRA' | 'INTER' }>(q: T) {
    return { ...q, gst: gstSplit(q.taxTotal, q.gstType) };
  }

  async listQuotations(ctx: RequestCtx, q: ListQuotationsQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where: Prisma.QuotationWhereInput = { companyId: ctx.companyId! };
    if (!this.canSeeAllQuotations(ctx)) where.createdById = ctx.userId;
    if (q.status) where.status = q.status as Prisma.QuotationWhereInput['status'];
    if (q.customerId) where.customerId = q.customerId;
    if (q.q) where.OR = [{ number: { contains: q.q, mode: 'insensitive' } }, { customer: { name: { contains: q.q, mode: 'insensitive' } } }];
    const [items, total] = await this.prisma.$transaction([
      this.prisma.quotation.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { customer: { select: { id: true, name: true } } } }),
      this.prisma.quotation.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getQuotation(ctx: RequestCtx, id: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, companyId: ctx.companyId!, ...(this.canSeeAllQuotations(ctx) ? {} : { createdById: ctx.userId }) },
      include: QUOTATION_INCLUDE,
    });
    if (!q) throw new NotFoundException('Quotation not found');
    return this.shapeQuotation(q);
  }

  async createQuotation(ctx: RequestCtx, dto: CreateQuotationDto) {
    const customer = await this.customerOrFail(ctx, dto.customerId);
    const calc = await this.resolveLines(ctx, dto.items);
    const gstType = await this.gstTypeFor(ctx, customer);
    const q = await this.prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, ctx.companyId!, 'QT');
      return tx.quotation.create({
        data: {
          companyId: ctx.companyId!, number, customerId: customer.id, validUntil: dto.validUntil, notes: dto.notes, gstType, createdById: ctx.userId,
          subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: calc.taxTotal, total: calc.total,
          items: { create: calc.lines.map(lineData) },
        },
        include: QUOTATION_INCLUDE,
      });
    });
    await this.audit.log(ctx, 'create', 'quotation', q.id, { number: q.number });
    return this.shapeQuotation(q);
  }

  private async editableQuotation(ctx: RequestCtx, id: string) {
    const q = await this.getQuotation(ctx, id);
    if (q.status !== 'DRAFT' && q.status !== 'REJECTED') throw new ConflictException('Only draft or rejected quotations can be edited');
    return q;
  }

  async updateQuotation(ctx: RequestCtx, id: string, dto: UpdateQuotationDto) {
    const existing = await this.editableQuotation(ctx, id);
    const customer = await this.customerOrFail(ctx, dto.customerId ?? existing.customerId);
    const gstType = await this.gstTypeFor(ctx, customer);
    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.QuotationUncheckedUpdateInput = {
        customerId: customer.id, validUntil: dto.validUntil, notes: dto.notes, gstType, status: 'DRAFT', approvedById: null, approvedAt: null,
      };
      if (dto.items) {
        const calc = await this.resolveLines(ctx, dto.items);
        await tx.quotationItem.deleteMany({ where: { quotationId: id } });
        await tx.quotationItem.createMany({ data: calc.lines.map((l) => ({ ...lineData(l), quotationId: id })) });
        Object.assign(data, { subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: calc.taxTotal, total: calc.total });
      }
      return tx.quotation.update({ where: { id }, data, include: QUOTATION_INCLUDE });
    });
    await this.audit.log(ctx, 'update', 'quotation', id);
    return this.shapeQuotation(updated);
  }

  async deleteQuotation(ctx: RequestCtx, id: string) {
    const q = await this.getQuotation(ctx, id);
    if (q.status !== 'DRAFT') throw new ConflictException('Only draft quotations can be deleted');
    await this.prisma.quotation.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'quotation', id, { number: q.number });
  }

  /** Guarded status change: only moves when the quotation is currently in one of `from`. */
  private async transition(ctx: RequestCtx, id: string, from: string[], to: string, extra: Prisma.QuotationUncheckedUpdateManyInput = {}) {
    await this.getQuotation(ctx, id);
    const res = await this.prisma.quotation.updateMany({
      where: { id, companyId: ctx.companyId!, status: { in: from as never[] } },
      data: { status: to as never, ...extra },
    });
    if (res.count === 0) throw new ConflictException(`Quotation must be ${from.join(' or ').toLowerCase().replace(/_/g, ' ')} to do this`);
    await this.audit.log(ctx, to.toLowerCase(), 'quotation', id);
    const q = await this.getQuotation(ctx, id);
    const link = `/quotations/${id}`;
    if (to === 'PENDING_APPROVAL') {
      await this.notifications.notifyPermission(ctx.companyId!, 'quotation:approve', { type: 'approval_needed', title: `Approval needed: quotation ${q.number}`, body: `${q.customer.name} · ₹${q.total.toFixed(2)}`, link }, { exclude: ctx.userId });
    } else if (to === 'APPROVED' || to === 'REJECTED') {
      await this.notifications.notify(ctx.companyId!, [q.createdById], { type: 'approval_result', title: `Quotation ${q.number} ${to === 'APPROVED' ? 'approved' : 'rejected'}`, body: q.customer.name, link }, { exclude: ctx.userId });
    }
    return q;
  }

  submitQuotation = (ctx: RequestCtx, id: string) => this.transition(ctx, id, ['DRAFT'], 'PENDING_APPROVAL');
  approveQuotation = (ctx: RequestCtx, id: string) => this.transition(ctx, id, ['PENDING_APPROVAL'], 'APPROVED', { approvedById: ctx.userId, approvedAt: new Date() });
  rejectQuotation = (ctx: RequestCtx, id: string) => this.transition(ctx, id, ['PENDING_APPROVAL'], 'REJECTED');
  sendQuotation = (ctx: RequestCtx, id: string) => this.transition(ctx, id, ['APPROVED'], 'SENT');
  acceptQuotation = (ctx: RequestCtx, id: string) => this.transition(ctx, id, ['APPROVED', 'SENT'], 'ACCEPTED');

  async convertQuotation(ctx: RequestCtx, id: string, dto: ConvertDto) {
    const q = await this.getQuotation(ctx, id);
    if (!['APPROVED', 'SENT', 'ACCEPTED'].includes(q.status)) throw new ConflictException('Only approved quotations can be converted to an invoice');
    const dueDate = new Date(Date.now() + (dto.dueInDays ?? 15) * 86_400_000);
    const invoice = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.quotation.updateMany({ where: { id, status: { in: ['APPROVED', 'SENT', 'ACCEPTED'] }, invoiceId: null }, data: { status: 'CONVERTED' } });
      if (claimed.count === 0) throw new ConflictException('Quotation was already converted');
      const created = await tx.invoice.create({
        data: {
          companyId: ctx.companyId!, customerId: q.customerId, quotationId: id, dueDate, notes: q.notes, gstType: q.gstType, createdById: ctx.userId,
          subtotal: q.subtotal, discountTotal: q.discountTotal, taxTotal: q.taxTotal, total: q.total,
          items: {
            create: q.items.map((i) => ({
              productId: i.productId, position: i.position, description: i.description, hsnCode: i.hsnCode, quantity: i.quantity, unitPrice: i.unitPrice, discountPct: i.discountPct,
              taxRate: i.taxRate, taxable: i.taxable, taxAmount: i.taxAmount, total: i.total,
            })),
          },
        },
        include: INVOICE_INCLUDE,
      });
      await tx.quotation.update({ where: { id }, data: { invoiceId: created.id } });
      return created;
    });
    await this.audit.log(ctx, 'convert', 'quotation', id, { invoiceId: invoice.id });
    return this.shapeInvoice(invoice);
  }

  /* ------------------------------- invoices ------------------------------ */

  private shapeInvoice(inv: InvoiceFull) {
    const balance = inv.total.minus(inv.amountPaid);
    const open = inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID';
    return {
      ...inv,
      balance: fmt(balance),
      isOverdue: open && inv.dueDate < new Date(),
      gst: gstSplit(inv.taxTotal, inv.gstType),
    };
  }

  async listInvoices(ctx: RequestCtx, q: ListInvoicesQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = this.invoiceFilter(ctx, q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { customer: { select: { id: true, name: true } } } }),
      this.prisma.invoice.count({ where }),
    ]);
    const now = new Date();
    const items = rows.map((i) => ({
      ...i, balance: fmt(i.total.minus(i.amountPaid)), isOverdue: (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') && i.dueDate < now,
    }));
    return { items, total, page, pageSize };
  }

  private invoiceFilter(ctx: RequestCtx, q: ListInvoicesQuery): Prisma.InvoiceWhereInput {
    const where: Prisma.InvoiceWhereInput = { companyId: ctx.companyId! };
    if (q.status) where.status = q.status as Prisma.InvoiceWhereInput['status'];
    if (q.customerId) where.customerId = q.customerId;
    if (q.overdue) Object.assign(where, { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: { lt: new Date() } });
    if (q.q) where.OR = [{ number: { contains: q.q, mode: 'insensitive' } }, { customer: { name: { contains: q.q, mode: 'insensitive' } } }];
    return where;
  }

  private async findInvoice(ctx: RequestCtx, id: string) {
    const inv = await this.prisma.invoice.findFirst({ where: { id, companyId: ctx.companyId! }, include: INVOICE_INCLUDE });
    if (!inv) throw new NotFoundException('Invoice not found');
    return inv;
  }

  async getInvoice(ctx: RequestCtx, id: string) {
    const inv = await this.findInvoice(ctx, id);
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: ctx.companyId! },
      select: { name: true, legalName: true, gstin: true, stateCode: true, website: true, logoUrl: true, brandColor: true },
    });
    return { ...this.shapeInvoice(inv), company };
  }

  async createInvoice(ctx: RequestCtx, dto: CreateInvoiceDto) {
    const customer = await this.customerOrFail(ctx, dto.customerId);
    const calc = await this.resolveLines(ctx, dto.items);
    const gstType = await this.gstTypeFor(ctx, customer);
    const inv = await this.prisma.invoice.create({
      data: {
        companyId: ctx.companyId!, customerId: customer.id, issueDate: dto.issueDate, dueDate: dto.dueDate, notes: dto.notes, gstType, createdById: ctx.userId,
        subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: calc.taxTotal, total: calc.total,
        items: { create: calc.lines.map(lineData) },
      },
      include: INVOICE_INCLUDE,
    });
    await this.audit.log(ctx, 'create', 'invoice', inv.id);
    return this.shapeInvoice(inv);
  }

  private async draftInvoice(ctx: RequestCtx, id: string) {
    const inv = await this.findInvoice(ctx, id);
    if (inv.status !== 'DRAFT') throw new ConflictException('Only draft invoices can be edited');
    return inv;
  }

  async updateInvoice(ctx: RequestCtx, id: string, dto: UpdateInvoiceDto) {
    const existing = await this.draftInvoice(ctx, id);
    const customer = await this.customerOrFail(ctx, dto.customerId ?? existing.customerId);
    const gstType = await this.gstTypeFor(ctx, customer);
    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.InvoiceUncheckedUpdateInput = { customerId: customer.id, issueDate: dto.issueDate, dueDate: dto.dueDate, notes: dto.notes, gstType };
      if (dto.items) {
        const calc = await this.resolveLines(ctx, dto.items);
        await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceItem.createMany({ data: calc.lines.map((l) => ({ ...lineData(l), invoiceId: id })) });
        Object.assign(data, { subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: calc.taxTotal, total: calc.total });
      }
      return tx.invoice.update({ where: { id }, data, include: INVOICE_INCLUDE });
    });
    await this.audit.log(ctx, 'update', 'invoice', id);
    return this.shapeInvoice(updated);
  }

  async deleteInvoice(ctx: RequestCtx, id: string) {
    await this.draftInvoice(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      // A deleted draft frees its source quotation to be converted again.
      await tx.quotation.updateMany({ where: { invoiceId: id }, data: { invoiceId: null, status: 'APPROVED' } });
      await tx.invoice.delete({ where: { id } });
    });
    await this.audit.log(ctx, 'delete', 'invoice', id);
  }

  /** Issuing assigns the legal number and takes stock out; any shortage rolls everything back. */
  async issueInvoice(ctx: RequestCtx, id: string) {
    const inv = await this.draftInvoice(ctx, id);
    const customer = await this.customerOrFail(ctx, inv.customerId);
    const gstType = await this.gstTypeFor(ctx, customer);
    const issued = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invoice.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'ISSUED' } });
      if (claimed.count === 0) throw new ConflictException('Invoice was already issued');
      const number = await nextNumber(tx, ctx.companyId!, 'INV');
      for (const item of inv.items) {
        if (!item.productId) continue;
        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        if (product.trackStock) {
          await applyStock(tx, { companyId: ctx.companyId!, productId: product.id, type: 'OUT', delta: item.quantity.neg(), reason: `Invoice ${number}`, refType: 'invoice', refId: id, userId: ctx.userId });
        }
      }
      return tx.invoice.update({ where: { id }, data: { number, gstType, issuedAt: new Date() }, include: INVOICE_INCLUDE });
    });
    await this.audit.log(ctx, 'issue', 'invoice', id, { number: issued.number });
    await this.alertLowStock(ctx, issued.items.map((i) => i.productId).filter((x): x is string => !!x));
    return this.shapeInvoice(issued);
  }

  private async alertLowStock(ctx: RequestCtx, productIds: string[]) {
    if (productIds.length === 0) return;
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds }, trackStock: true, deletedAt: null } });
    for (const p of products.filter((x) => x.stockQty.lte(x.reorderLevel))) {
      await this.notifications.notifyPermission(ctx.companyId!, 'inventory:create', { type: 'low_stock', title: `Low stock: ${p.name}`, body: `${p.stockQty.toString()} ${p.unit} left (reorder at ${p.reorderLevel.toString()})`, link: '/inventory' });
    }
  }

  async voidInvoice(ctx: RequestCtx, id: string) {
    const inv = await this.findInvoice(ctx, id);
    if (inv.status !== 'ISSUED') {
      throw new ConflictException(inv.status === 'PARTIALLY_PAID' || inv.status === 'PAID' ? 'Invoices with payments cannot be voided; remove the payments first' : 'Only issued invoices can be voided');
    }
    if (!inv.amountPaid.isZero()) throw new ConflictException('Invoices with payments cannot be voided; remove the payments first');
    const voided = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invoice.updateMany({ where: { id, status: 'ISSUED' }, data: { status: 'VOID', voidedAt: new Date() } });
      if (claimed.count === 0) throw new ConflictException('Invoice state changed; reload and retry');
      for (const item of inv.items) {
        if (!item.productId) continue;
        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        if (product.trackStock) {
          await applyStock(tx, { companyId: ctx.companyId!, productId: product.id, type: 'IN', delta: item.quantity, reason: `Void ${inv.number}`, refType: 'invoice', refId: id, userId: ctx.userId });
        }
      }
      return tx.invoice.findUniqueOrThrow({ where: { id }, include: INVOICE_INCLUDE });
    });
    await this.audit.log(ctx, 'void', 'invoice', id, { number: inv.number });
    return this.shapeInvoice(voided);
  }

  /* ------------------------------- payments ------------------------------ */

  async recordPayment(ctx: RequestCtx, id: string, dto: RecordPaymentDto) {
    const amount = new Dec(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Payment amount must be greater than zero');
    const inv = await this.findInvoice(ctx, id);
    if (inv.status !== 'ISSUED' && inv.status !== 'PARTIALLY_PAID') throw new ConflictException('Payments can only be recorded against issued invoices with a balance');
    const updated = await this.prisma.$transaction(async (tx) => {
      // The database increments the paid amount; if two payments race past the balance the transaction fails.
      const after = await tx.invoice.update({ where: { id }, data: { amountPaid: { increment: amount } } });
      if (after.amountPaid.gt(after.total)) throw new BadRequestException(`Payment exceeds the outstanding balance of ${fmt(after.total.minus(after.amountPaid.minus(amount)))}`);
      await tx.payment.create({
        data: { companyId: ctx.companyId!, invoiceId: id, amount, method: dto.method ?? 'BANK_TRANSFER', reference: dto.reference, paidAt: dto.paidAt, userId: ctx.userId },
      });
      return tx.invoice.update({ where: { id }, data: { status: after.amountPaid.eq(after.total) ? 'PAID' : 'PARTIALLY_PAID' }, include: INVOICE_INCLUDE });
    });
    await this.audit.log(ctx, 'payment', 'invoice', id, { amount: dto.amount, method: dto.method ?? 'BANK_TRANSFER' });
    await this.notifications.notifyPermission(ctx.companyId!, 'payment:read', {
      type: 'payment_received', title: `Payment received: ₹${amount.toFixed(2)}`, body: `${updated.number ?? ''} · ${updated.customer.name}${updated.status === 'PAID' ? ' · fully paid' : ''}`, link: `/invoices/${id}`,
    }, { exclude: ctx.userId });
    return this.shapeInvoice(updated);
  }

  async deletePayment(ctx: RequestCtx, invoiceId: string, paymentId: string) {
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, invoiceId, companyId: ctx.companyId! } });
    if (!payment) throw new NotFoundException('Payment not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.payment.delete({ where: { id: paymentId } });
      const after = await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: { decrement: payment.amount } } });
      return tx.invoice.update({ where: { id: invoiceId }, data: { status: after.amountPaid.isZero() ? 'ISSUED' : 'PARTIALLY_PAID' }, include: INVOICE_INCLUDE });
    });
    await this.audit.log(ctx, 'delete_payment', 'invoice', invoiceId, { amount: payment.amount.toString() });
    return this.shapeInvoice(updated);
  }

  async exportInvoices(ctx: RequestCtx, q: ListInvoicesQuery) {
    const rows = await this.prisma.invoice.findMany({
      where: this.invoiceFilter(ctx, q), orderBy: { createdAt: 'desc' }, take: 50_000, include: { customer: { select: { name: true, gstin: true } } },
    });
    await this.audit.log(ctx, 'export', 'invoice', undefined, { count: rows.length });
    return toCsv(
      ['number', 'customer', 'gstin', 'status', 'issueDate', 'dueDate', 'subtotal', 'discountTotal', 'taxTotal', 'total', 'amountPaid', 'balance'],
      rows.map((r) => ({
        ...r, customer: r.customer.name, gstin: r.customer.gstin, subtotal: fmt(r.subtotal), discountTotal: fmt(r.discountTotal), taxTotal: fmt(r.taxTotal),
        total: fmt(r.total), amountPaid: fmt(r.amountPaid), balance: fmt(r.total.minus(r.amountPaid)),
      })),
    );
  }
}
