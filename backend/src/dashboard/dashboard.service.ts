import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { TargetsService } from '../targets/targets.service';

export interface Period {
  from: Date;
  to: Date;
}

const dec = (v: Prisma.Decimal | null | undefined) => (v ?? new Prisma.Decimal(0)).toFixed(2);

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private targets: TargetsService,
  ) {}

  /** Every figure is aggregated from database rows; nothing is cached or hard-coded. */
  async company(ctx: RequestCtx, { from, to }: Period) {
    const companyId = ctx.companyId!;
    const leadScope: Prisma.LeadWhereInput = { companyId, deletedAt: null, ...(ctx.permissions.has('lead:view_all') ? {} : { assignedToId: ctx.userId }) };
    const dealScope: Prisma.DealWhereInput = { companyId, deletedAt: null, ...(ctx.permissions.has('deal:view_all') ? {} : { ownerId: ctx.userId }) };
    const now = new Date();

    const [leadsByStatus, leadsBySource, leadsInPeriod, customers, openDeals, wonDeals, byStage, followUps, targets] = await Promise.all([
      this.prisma.lead.groupBy({ by: ['status'], where: leadScope, _count: true }),
      this.prisma.lead.groupBy({ by: ['source'], where: { ...leadScope, createdAt: { gte: from, lte: to } }, _count: true }),
      this.prisma.lead.count({ where: { ...leadScope, createdAt: { gte: from, lte: to } } }),
      this.prisma.customer.count({ where: { companyId, deletedAt: null } }),
      this.prisma.deal.aggregate({ where: { ...dealScope, stage: { kind: 'OPEN' } }, _sum: { value: true }, _count: true }),
      this.prisma.deal.aggregate({ where: { ...dealScope, stage: { kind: 'WON' }, closedAt: { gte: from, lte: to } }, _sum: { value: true }, _count: true }),
      this.prisma.deal.groupBy({ by: ['stageId'], where: dealScope, _sum: { value: true }, _count: true }),
      this.prisma.activity.count({ where: { companyId, userId: ctx.userId, completedAt: null, dueAt: { not: null, lte: now } } }),
      ctx.permissions.has('target:read')
        ? this.prisma.salesTarget.findMany({ where: { companyId, periodEnd: { gte: now } }, orderBy: { periodEnd: 'asc' } })
        : Promise.resolve([]),
    ]);

    const stages = await this.prisma.pipelineStage.findMany({
      where: { pipeline: { companyId, isDefault: true } },
      orderBy: { position: 'asc' },
      select: { id: true, name: true, kind: true },
    });
    const converted = leadsByStatus.find((s) => s.status === 'CONVERTED')?._count ?? 0;
    const totalLeads = leadsByStatus.reduce((n, s) => n + s._count, 0);

    return {
      period: { from, to },
      leads: {
        total: totalLeads,
        inPeriod: leadsInPeriod,
        byStatus: Object.fromEntries(leadsByStatus.map((s) => [s.status, s._count])),
        bySource: leadsBySource.map((s) => ({ source: s.source, count: s._count })).sort((a, b) => b.count - a.count),
        conversionRate: totalLeads ? Math.round((converted / totalLeads) * 1000) / 10 : 0,
      },
      customers,
      deals: {
        openCount: openDeals._count,
        openValue: dec(openDeals._sum.value),
        wonCount: wonDeals._count,
        wonValue: dec(wonDeals._sum.value),
        byStage: stages.map((s) => {
          const g = byStage.find((x) => x.stageId === s.id);
          return { stage: s.name, kind: s.kind, count: g?._count ?? 0, value: dec(g?._sum.value) };
        }),
      },
      followUpsDue: followUps,
      targets: await Promise.all(targets.map((t) => this.targets.progress(companyId, t))),
    };
  }

  /** Consolidated view across all companies in the organization. */
  async group(ctx: RequestCtx, { from, to }: Period) {
    const companies = await this.prisma.company.findMany({
      where: { orgId: ctx.orgId, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, status: true },
    });
    const ids = companies.map((c) => c.id);
    const [leads, newLeads, customers, open, won, users] = await Promise.all([
      this.prisma.lead.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null }, _count: true }),
      this.prisma.lead.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null, createdAt: { gte: from, lte: to } }, _count: true }),
      this.prisma.customer.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null }, _count: true }),
      this.prisma.deal.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null, stage: { kind: 'OPEN' } }, _sum: { value: true } }),
      this.prisma.deal.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null, stage: { kind: 'WON' }, closedAt: { gte: from, lte: to } }, _sum: { value: true }, _count: true }),
      this.prisma.user.count({ where: { orgId: ctx.orgId, deletedAt: null } }),
    ]);
    const rows = companies.map((c) => ({
      ...c,
      leads: leads.find((x) => x.companyId === c.id)?._count ?? 0,
      newLeads: newLeads.find((x) => x.companyId === c.id)?._count ?? 0,
      customers: customers.find((x) => x.companyId === c.id)?._count ?? 0,
      openPipelineValue: dec(open.find((x) => x.companyId === c.id)?._sum.value),
      wonCount: won.find((x) => x.companyId === c.id)?._count ?? 0,
      wonRevenue: dec(won.find((x) => x.companyId === c.id)?._sum.value),
    }));
    const sum = (key: 'openPipelineValue' | 'wonRevenue') => rows.reduce((t, r) => t.plus(r[key]), new Prisma.Decimal(0)).toFixed(2);
    return {
      period: { from, to },
      totals: {
        companies: rows.length,
        users,
        leads: rows.reduce((n, r) => n + r.leads, 0),
        customers: rows.reduce((n, r) => n + r.customers, 0),
        wonDeals: rows.reduce((n, r) => n + r.wonCount, 0),
        wonRevenue: sum('wonRevenue'),
        openPipelineValue: sum('openPipelineValue'),
      },
      companies: rows,
    };
  }
}
