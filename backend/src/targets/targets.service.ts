import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SalesTarget } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { CreateTargetDto, UpdateTargetDto } from './targets.dto';

@Injectable()
export class TargetsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Achieved value is always computed from won deals closed inside the target period. */
  async progress(companyId: string, t: SalesTarget) {
    const where: Prisma.DealWhereInput = {
      companyId,
      deletedAt: null,
      stage: { kind: 'WON' },
      closedAt: { gte: t.periodStart, lte: t.periodEnd },
    };
    let achieved: Prisma.Decimal;
    if (t.metric === 'REVENUE') {
      const agg = await this.prisma.deal.aggregate({ where, _sum: { value: true } });
      achieved = agg._sum.value ?? new Prisma.Decimal(0);
    } else {
      achieved = new Prisma.Decimal(await this.prisma.deal.count({ where }));
    }
    const pct = t.targetValue.isZero() ? 0 : achieved.div(t.targetValue).mul(100).toDecimalPlaces(1).toNumber();
    return {
      id: t.id, name: t.name, metric: t.metric, periodStart: t.periodStart, periodEnd: t.periodEnd,
      targetValue: t.targetValue.toFixed(2), achieved: achieved.toFixed(2), percent: pct,
    };
  }

  async list(ctx: RequestCtx) {
    const targets = await this.prisma.salesTarget.findMany({ where: { companyId: ctx.companyId! }, orderBy: { periodEnd: 'desc' } });
    return Promise.all(targets.map((t) => this.progress(ctx.companyId!, t)));
  }

  private checkPeriod(start: Date, end: Date) {
    if (end <= start) throw new BadRequestException('periodEnd must be after periodStart');
  }

  async create(ctx: RequestCtx, dto: CreateTargetDto) {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    this.checkPeriod(periodStart, periodEnd);
    const target = await this.prisma.salesTarget.create({ data: { ...dto, periodStart, periodEnd, companyId: ctx.companyId! } });
    await this.audit.log(ctx, 'create', 'target', target.id);
    return this.progress(ctx.companyId!, target);
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateTargetDto) {
    const existing = await this.prisma.salesTarget.findFirst({ where: { id, companyId: ctx.companyId! } });
    if (!existing) throw new NotFoundException('Target not found');
    const periodStart = dto.periodStart ? new Date(dto.periodStart) : existing.periodStart;
    const periodEnd = dto.periodEnd ? new Date(dto.periodEnd) : existing.periodEnd;
    this.checkPeriod(periodStart, periodEnd);
    const target = await this.prisma.salesTarget.update({ where: { id }, data: { name: dto.name, targetValue: dto.targetValue, periodStart, periodEnd } });
    await this.audit.log(ctx, 'update', 'target', id, { ...dto });
    return this.progress(ctx.companyId!, target);
  }

  async remove(ctx: RequestCtx, id: string) {
    const res = await this.prisma.salesTarget.deleteMany({ where: { id, companyId: ctx.companyId! } });
    if (!res.count) throw new NotFoundException('Target not found');
    await this.audit.log(ctx, 'delete', 'target', id);
  }
}
