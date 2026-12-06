import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { normalizeEmail, toCsv } from '../common/util';
import { ContactDto, CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private filter(ctx: RequestCtx, q: ListCustomersQuery): Prisma.CustomerWhereInput {
    const where: Prisma.CustomerWhereInput = { companyId: ctx.companyId!, deletedAt: null };
    if (q.status) where.status = q.status;
    if (q.q) where.OR = ['name', 'email', 'phone', 'businessName'].map((f) => ({ [f]: { contains: q.q, mode: 'insensitive' } }));
    return where;
  }

  async list(ctx: RequestCtx, q: ListCustomersQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = this.filter(ctx, q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.customer.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async get(ctx: RequestCtx, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, companyId: ctx.companyId!, deletedAt: null },
      include: {
        contacts: { orderBy: { createdAt: 'asc' } },
        deals: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, include: { stage: { select: { name: true, kind: true } } } },
        activities: { orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { id: true, name: true } } } },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async create(ctx: RequestCtx, dto: CreateCustomerDto) {
    const customer = await this.prisma.customer.create({ data: { ...dto, email: normalizeEmail(dto.email), companyId: ctx.companyId! } });
    await this.audit.log(ctx, 'create', 'customer', customer.id);
    return customer;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateCustomerDto) {
    await this.get(ctx, id);
    const customer = await this.prisma.customer.update({
      where: { id },
      data: { ...dto, ...(dto.email !== undefined ? { email: normalizeEmail(dto.email) } : {}) },
    });
    await this.audit.log(ctx, 'update', 'customer', id, { ...dto });
    return customer;
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.get(ctx, id);
    await this.prisma.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log(ctx, 'delete', 'customer', id);
  }

  async addContact(ctx: RequestCtx, customerId: string, dto: ContactDto) {
    await this.get(ctx, customerId);
    return this.prisma.contact.create({ data: { ...dto, companyId: ctx.companyId!, customerId } });
  }

  async updateContact(ctx: RequestCtx, customerId: string, contactId: string, dto: ContactDto) {
    const res = await this.prisma.contact.updateMany({ where: { id: contactId, customerId, companyId: ctx.companyId! }, data: dto });
    if (!res.count) throw new NotFoundException('Contact not found');
    return this.prisma.contact.findUnique({ where: { id: contactId } });
  }

  async removeContact(ctx: RequestCtx, customerId: string, contactId: string) {
    const res = await this.prisma.contact.deleteMany({ where: { id: contactId, customerId, companyId: ctx.companyId! } });
    if (!res.count) throw new NotFoundException('Contact not found');
  }

  async exportCsv(ctx: RequestCtx, q: ListCustomersQuery) {
    const rows = await this.prisma.customer.findMany({ where: this.filter(ctx, q), orderBy: { createdAt: 'desc' }, take: 50_000 });
    await this.audit.log(ctx, 'export', 'customer', undefined, { count: rows.length });
    return toCsv(['name', 'email', 'phone', 'businessName', 'industry', 'city', 'gstin', 'status', 'createdAt'], rows);
  }
}
