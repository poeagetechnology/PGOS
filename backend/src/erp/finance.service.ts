import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { toCsv } from '../common/util';
import { CreateExpenseDto, ListExpensesQuery, SummaryQuery, UpdateExpenseDto } from './finance.dto';
import { Dec, fmt } from './money';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

@Injectable()
export class FinanceService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private expenseWhere(ctx: RequestCtx, q: ListExpensesQuery): Prisma.ExpenseWhereInput {
    const where: Prisma.ExpenseWhereInput = { companyId: ctx.companyId!, deletedAt: null };
    if (q.category) where.category = { equals: q.category, mode: 'insensitive' };
    if (q.status) where.status = q.status;
    if (q.from || q.to) where.date = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
    return where;
  }

  async listExpenses(ctx: RequestCtx, q: ListExpensesQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = this.expenseWhere(ctx, q);
    const [items, total, sum] = await this.prisma.$transaction([
      this.prisma.expense.findMany({ where, orderBy: { date: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { items, total, page, pageSize, totalAmount: fmt(sum._sum.amount) };
  }

  async createExpense(ctx: RequestCtx, dto: CreateExpenseDto) {
    if (dto.taxAmount && new Dec(dto.taxAmount).gt(dto.amount)) throw new BadRequestException('taxAmount cannot exceed amount');
    const e = await this.prisma.expense.create({ data: { ...dto, companyId: ctx.companyId! } });
    await this.audit.log(ctx, 'create', 'expense', e.id, { amount: dto.amount });
    return e;
  }

  async updateExpense(ctx: RequestCtx, id: string, dto: UpdateExpenseDto) {
    const existing = await this.prisma.expense.findFirst({ where: { id, companyId: ctx.companyId!, deletedAt: null } });
    if (!existing) throw new NotFoundException('Expense not found');
    const amount = new Dec(dto.amount ?? existing.amount);
    if (new Dec(dto.taxAmount ?? existing.taxAmount).gt(amount)) throw new BadRequestException('taxAmount cannot exceed amount');
    const e = await this.prisma.expense.update({ where: { id }, data: dto });
    await this.audit.log(ctx, 'update', 'expense', id, { ...dto });
    return e;
  }

  async removeExpense(ctx: RequestCtx, id: string) {
    const res = await this.prisma.expense.updateMany({ where: { id, companyId: ctx.companyId!, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!res.count) throw new NotFoundException('Expense not found');
    await this.audit.log(ctx, 'delete', 'expense', id);
  }

  async exportExpenses(ctx: RequestCtx, q: ListExpensesQuery) {
    const rows = await this.prisma.expense.findMany({ where: this.expenseWhere(ctx, q), orderBy: { date: 'desc' }, take: 50_000 });
    await this.audit.log(ctx, 'export', 'expense', undefined, { count: rows.length });
    return toCsv(['date', 'category', 'description', 'vendor', 'amount', 'taxAmount', 'status'], rows.map((r) => ({ ...r, amount: fmt(r.amount), taxAmount: fmt(r.taxAmount) })));
  }

  /** Every figure comes from payments, invoices and expenses in the database. */
  async summary(ctx: RequestCtx, q: SummaryQuery) {
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * 86_400_000);
    if (from > to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > 366 * 86_400_000) throw new BadRequestException('The reporting period cannot exceed one year');
    const companyId = ctx.companyId!;
    const now = new Date();

    const [payments, expenses, invoiced, openInvoices, unpaid] = await Promise.all([
      this.prisma.payment.findMany({ where: { companyId, paidAt: { gte: from, lte: to } }, select: { paidAt: true, amount: true } }),
      this.prisma.expense.findMany({ where: { companyId, deletedAt: null, status: 'PAID', date: { gte: from, lte: to } }, select: { date: true, amount: true, category: true } }),
      this.prisma.invoice.aggregate({ where: { companyId, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] }, issuedAt: { gte: from, lte: to } }, _sum: { total: true, taxTotal: true }, _count: true }),
      this.prisma.invoice.findMany({ where: { companyId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, select: { total: true, amountPaid: true, dueDate: true } }),
      this.prisma.expense.aggregate({ where: { companyId, deletedAt: null, status: 'UNPAID' }, _sum: { amount: true } }),
    ]);

    const sum = (rows: { amount: Prisma.Decimal }[]) => rows.reduce((t, r) => t.plus(r.amount), new Dec(0));
    const income = sum(payments);
    const spent = sum(expenses);

    const months = new Map<string, { income: Prisma.Decimal; expenses: Prisma.Decimal }>();
    const bucket = (d: Date) => {
      const k = monthKey(d);
      if (!months.has(k)) months.set(k, { income: new Dec(0), expenses: new Dec(0) });
      return months.get(k)!;
    };
    for (const p of payments) { const b = bucket(p.paidAt); b.income = b.income.plus(p.amount); }
    for (const e of expenses) { const b = bucket(e.date); b.expenses = b.expenses.plus(e.amount); }

    const byCategory = new Map<string, Prisma.Decimal>();
    for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? new Dec(0)).plus(e.amount));

    const aging = { current: new Dec(0), days1to30: new Dec(0), days31to60: new Dec(0), days61plus: new Dec(0) };
    let receivable = new Dec(0);
    let overdue = new Dec(0);
    for (const inv of openInvoices) {
      const balance = inv.total.minus(inv.amountPaid);
      receivable = receivable.plus(balance);
      const daysLate = Math.floor((now.getTime() - inv.dueDate.getTime()) / 86_400_000);
      if (inv.dueDate >= now) aging.current = aging.current.plus(balance);
      else {
        overdue = overdue.plus(balance);
        if (daysLate <= 30) aging.days1to30 = aging.days1to30.plus(balance);
        else if (daysLate <= 60) aging.days31to60 = aging.days31to60.plus(balance);
        else aging.days61plus = aging.days61plus.plus(balance);
      }
    }

    return {
      period: { from, to },
      income: fmt(income),
      expenses: fmt(spent),
      netCashFlow: fmt(income.minus(spent)),
      invoiced: { count: invoiced._count, total: fmt(invoiced._sum.total), gstCollected: fmt(invoiced._sum.taxTotal) },
      receivables: {
        outstanding: fmt(receivable), overdue: fmt(overdue), openInvoices: openInvoices.length,
        aging: { current: fmt(aging.current), days1to30: fmt(aging.days1to30), days31to60: fmt(aging.days31to60), days61plus: fmt(aging.days61plus) },
      },
      payables: { unpaidExpenses: fmt(unpaid._sum.amount) },
      monthly: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, income: fmt(v.income), expenses: fmt(v.expenses), net: fmt(v.income.minus(v.expenses)) })),
      expensesByCategory: [...byCategory.entries()].sort(([, a], [, b]) => b.comparedTo(a)).map(([category, amount]) => ({ category, amount: fmt(amount) })),
    };
  }
}
