import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { toCsv } from '../common/util';
import { LeadsService } from '../leads/leads.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateDealDto, ListDealsQuery, MoveDealDto, UpdateDealDto } from './deals.dto';

@Injectable()
export class DealsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private leads: LeadsService,
    private notifications: NotificationsService,
  ) {}

  private baseWhere(ctx: RequestCtx): Prisma.DealWhereInput {
    const where: Prisma.DealWhereInput = { companyId: ctx.companyId!, deletedAt: null };
    if (!ctx.permissions.has('deal:view_all')) where.ownerId = ctx.userId;
    return where;
  }

  private filter(ctx: RequestCtx, q: ListDealsQuery): Prisma.DealWhereInput {
    const where = this.baseWhere(ctx);
    if (q.pipelineId) where.pipelineId = q.pipelineId;
    if (q.stageId) where.stageId = q.stageId;
    if (q.ownerId && ctx.permissions.has('deal:view_all')) where.ownerId = q.ownerId;
    if (q.state) where.stage = { kind: q.state.toUpperCase() as 'OPEN' | 'WON' | 'LOST' };
    if (q.q) where.title = { contains: q.q, mode: 'insensitive' };
    return where;
  }

  private readonly include = {
    stage: { select: { id: true, name: true, kind: true, probability: true } },
    customer: { select: { id: true, name: true } },
    owner: { select: { id: true, name: true } },
  } satisfies Prisma.DealInclude;

  async list(ctx: RequestCtx, q: ListDealsQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = this.filter(ctx, q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.deal.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: this.include }),
      this.prisma.deal.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Kanban data: every stage of the pipeline with its deals. */
  async board(ctx: RequestCtx, pipelineId?: string) {
    const pipeline = await this.prisma.pipeline.findFirst({
      where: { companyId: ctx.companyId!, ...(pipelineId ? { id: pipelineId } : { isDefault: true }) },
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found');
    const deals = await this.prisma.deal.findMany({
      where: { ...this.baseWhere(ctx), pipelineId: pipeline.id },
      orderBy: { updatedAt: 'desc' },
      include: this.include,
    });
    return {
      pipeline: { id: pipeline.id, name: pipeline.name },
      stages: pipeline.stages.map((s) => {
        const items = deals.filter((d) => d.stageId === s.id);
        const total = items.reduce((sum, d) => sum.plus(d.value), new Prisma.Decimal(0));
        return { ...s, deals: items, total: total.toFixed(2) };
      }),
    };
  }

  async get(ctx: RequestCtx, id: string) {
    const deal = await this.prisma.deal.findFirst({
      where: { ...this.baseWhere(ctx), id },
      include: { ...this.include, activities: { orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { id: true, name: true } } } } },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    return deal;
  }

  private async assertRefs(ctx: RequestCtx, refs: { customerId?: string; leadId?: string; ownerId?: string }) {
    const companyId = ctx.companyId!;
    if (refs.customerId && !(await this.prisma.customer.findFirst({ where: { id: refs.customerId, companyId, deletedAt: null } }))) {
      throw new BadRequestException('Customer not found in this company');
    }
    if (refs.leadId && !(await this.prisma.lead.findFirst({ where: { id: refs.leadId, companyId, deletedAt: null } }))) {
      throw new BadRequestException('Lead not found in this company');
    }
    if (refs.ownerId) await this.leads.assertAssignable(companyId, refs.ownerId);
  }

  async create(ctx: RequestCtx, dto: CreateDealDto) {
    await this.assertRefs(ctx, dto);
    const pipeline = await this.prisma.pipeline.findFirst({
      where: { companyId: ctx.companyId!, ...(dto.pipelineId ? { id: dto.pipelineId } : { isDefault: true }) },
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    if (!pipeline) throw new BadRequestException('Pipeline not found');
    const stage = dto.stageId ? pipeline.stages.find((s) => s.id === dto.stageId) : pipeline.stages[0];
    if (!stage) throw new BadRequestException('Stage does not belong to the pipeline');
    if (stage.kind === 'LOST') throw new BadRequestException('A deal cannot be created directly in a lost stage');

    const deal = await this.prisma.deal.create({
      data: {
        companyId: ctx.companyId!, pipelineId: pipeline.id, stageId: stage.id, title: dto.title, value: dto.value ?? '0',
        expectedCloseDate: dto.expectedCloseDate, customerId: dto.customerId, leadId: dto.leadId, ownerId: dto.ownerId ?? ctx.userId,
        closedAt: stage.kind === 'WON' ? new Date() : null,
      },
      include: this.include,
    });
    await this.audit.log(ctx, 'create', 'deal', deal.id);
    return deal;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateDealDto) {
    await this.get(ctx, id);
    if (dto.ownerId && !ctx.permissions.has('deal:view_all')) throw new BadRequestException('You cannot reassign deals');
    await this.assertRefs(ctx, dto);
    const deal = await this.prisma.deal.update({ where: { id }, data: dto, include: this.include });
    await this.audit.log(ctx, 'update', 'deal', id, { ...dto });
    return deal;
  }

  async move(ctx: RequestCtx, id: string, dto: MoveDealDto) {
    const deal = await this.get(ctx, id);
    const stage = await this.prisma.pipelineStage.findFirst({ where: { id: dto.stageId, pipelineId: deal.pipelineId } });
    if (!stage) throw new BadRequestException('Stage does not belong to the deal pipeline');
    if (stage.kind === 'LOST' && !dto.lostReason) throw new BadRequestException('lostReason is required when marking a deal lost');

    const updated = await this.prisma.deal.update({
      where: { id },
      data: {
        stageId: stage.id,
        closedAt: stage.kind === 'OPEN' ? null : new Date(),
        lostReason: stage.kind === 'LOST' ? dto.lostReason : null,
      },
      include: this.include,
    });
    await this.prisma.activity.create({
      data: { companyId: ctx.companyId!, dealId: id, userId: ctx.userId, type: 'STATUS_CHANGE', subject: `Stage: ${deal.stage.name} → ${stage.name}` },
    });
    await this.audit.log(ctx, 'move', 'deal', id, { from: deal.stage.name, to: stage.name });
    if (stage.kind === 'WON' && deal.stage.kind !== 'WON') {
      await this.notifications.notifyPermission(ctx.companyId!, 'deal:view_all', { type: 'deal_won', title: `Deal won: ${updated.title}`, body: `₹${updated.value.toFixed(2)}${updated.owner ? ` · ${updated.owner.name}` : ''}`, link: '/pipeline' }, { exclude: ctx.userId, also: [updated.ownerId] });
    }
    return updated;
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.get(ctx, id);
    await this.prisma.deal.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log(ctx, 'delete', 'deal', id);
  }

  async exportCsv(ctx: RequestCtx, q: ListDealsQuery) {
    const deals = await this.prisma.deal.findMany({ where: this.filter(ctx, q), orderBy: { createdAt: 'desc' }, take: 50_000, include: this.include });
    await this.audit.log(ctx, 'export', 'deal', undefined, { count: deals.length });
    return toCsv(
      ['title', 'value', 'stage', 'customer', 'owner', 'expectedCloseDate', 'closedAt', 'createdAt'],
      deals.map((d) => ({ ...d, value: d.value.toFixed(2), stage: d.stage.name, customer: d.customer?.name, owner: d.owner?.name })),
    );
  }
}
