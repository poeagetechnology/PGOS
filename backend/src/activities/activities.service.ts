import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { CreateActivityDto, ListActivitiesQuery, UpdateActivityDto } from './activities.dto';

@Injectable()
export class ActivitiesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // Users without "view all" may only act on records assigned to / owned by them.
  private async assertVisible(ctx: RequestCtx, refs: { leadId?: string | null; customerId?: string | null; dealId?: string | null }) {
    const companyId = ctx.companyId!;
    if (refs.leadId) {
      const lead = await this.prisma.lead.findFirst({
        where: { id: refs.leadId, companyId, deletedAt: null, ...(ctx.permissions.has('lead:view_all') ? {} : { assignedToId: ctx.userId }) },
      });
      if (!lead) throw new NotFoundException('Lead not found');
    }
    if (refs.customerId && !(await this.prisma.customer.findFirst({ where: { id: refs.customerId, companyId, deletedAt: null } }))) {
      throw new NotFoundException('Customer not found');
    }
    if (refs.dealId) {
      const deal = await this.prisma.deal.findFirst({
        where: { id: refs.dealId, companyId, deletedAt: null, ...(ctx.permissions.has('deal:view_all') ? {} : { ownerId: ctx.userId }) },
      });
      if (!deal) throw new NotFoundException('Deal not found');
    }
  }

  async list(ctx: RequestCtx, q: ListActivitiesQuery) {
    const where: Prisma.ActivityWhereInput = { companyId: ctx.companyId!, type: { not: 'STATUS_CHANGE' } };
    if (q.leadId || q.customerId || q.dealId) {
      await this.assertVisible(ctx, q);
      Object.assign(where, { leadId: q.leadId, customerId: q.customerId, dealId: q.dealId });
    } else if (!ctx.permissions.has('lead:view_all') || !ctx.permissions.has('deal:view_all')) {
      where.userId = ctx.userId;
    }
    if (q.pending === 'true') Object.assign(where, { completedAt: null, dueAt: { not: null } });
    return this.prisma.activity.findMany({
      where,
      orderBy: q.pending === 'true' ? { dueAt: 'asc' } : { createdAt: 'desc' },
      take: q.limit ?? 50,
      include: { user: { select: { id: true, name: true } }, lead: { select: { id: true, name: true } }, customer: { select: { id: true, name: true } }, deal: { select: { id: true, title: true } } },
    });
  }

  async create(ctx: RequestCtx, dto: CreateActivityDto) {
    if (!dto.leadId && !dto.customerId && !dto.dealId) throw new BadRequestException('Link the activity to a lead, customer or deal');
    await this.assertVisible(ctx, dto);
    const activity = await this.prisma.activity.create({ data: { ...dto, companyId: ctx.companyId!, userId: ctx.userId } });
    await this.audit.log(ctx, 'create', 'activity', activity.id);
    return activity;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateActivityDto) {
    const existing = await this.prisma.activity.findFirst({ where: { id, companyId: ctx.companyId!, type: { not: 'STATUS_CHANGE' } } });
    if (!existing) throw new NotFoundException('Activity not found');
    await this.assertVisible(ctx, existing);
    const { completed, ...rest } = dto;
    return this.prisma.activity.update({
      where: { id },
      data: { ...rest, ...(completed !== undefined ? { completedAt: completed ? new Date() : null } : {}) },
    });
  }

  async remove(ctx: RequestCtx, id: string) {
    const existing = await this.prisma.activity.findFirst({ where: { id, companyId: ctx.companyId!, type: { not: 'STATUS_CHANGE' } } });
    if (!existing) throw new NotFoundException('Activity not found');
    await this.assertVisible(ctx, existing);
    await this.prisma.activity.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'activity', id);
  }
}
