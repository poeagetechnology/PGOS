import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateEventDto, UpdateEventDto } from './calendar.dto';

const EVENT_INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  attendees: { select: { user: { select: { id: true, name: true } } } },
} satisfies Prisma.CalendarEventInclude;

type EventRow = Prisma.CalendarEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

const MAX_RANGE_DAYS = 100;
const fmtWhen = (d: Date) => d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

@Injectable()
export class CalendarService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
  ) {}

  private visible(ctx: RequestCtx): Prisma.CalendarEventWhereInput {
    return {
      companyId: ctx.companyId!,
      OR: [{ shared: true }, { createdById: ctx.userId }, { attendees: { some: { userId: ctx.userId } } }],
    };
  }

  private shape(ctx: RequestCtx, e: EventRow) {
    return {
      ...e,
      attendees: e.attendees.map((a) => a.user),
      canEdit: e.createdById === ctx.userId || ctx.permissions.has('calendar:manage_settings'),
    };
  }

  private async assertMembers(ctx: RequestCtx, ids: string[]) {
    if (ids.length === 0) return;
    const found = await this.prisma.user.count({
      where: { id: { in: ids }, orgId: ctx.orgId, deletedAt: null, status: 'ACTIVE', userRoles: { some: { OR: [{ companyId: ctx.companyId! }, { companyId: null }] } } },
    });
    if (found !== new Set(ids).size) throw new BadRequestException('Every attendee must be an active member of this company');
  }

  private checkTimes(startsAt: Date, endsAt: Date) {
    if (endsAt < startsAt) throw new BadRequestException('The event cannot end before it starts');
  }

  /** One feed for the calendar screen: events, my CRM follow-ups and (for finance roles) invoice due dates. */
  async feed(ctx: RequestCtx, fromIso: string, toIso: string) {
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (to < from) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) throw new BadRequestException(`Choose a range of at most ${MAX_RANGE_DAYS} days`);
    const companyId = ctx.companyId!;

    const [events, followUps, invoices] = await Promise.all([
      this.prisma.calendarEvent.findMany({
        where: { AND: [this.visible(ctx), { startsAt: { lte: to }, endsAt: { gte: from } }] },
        orderBy: { startsAt: 'asc' },
        include: EVENT_INCLUDE,
      }),
      this.prisma.activity.findMany({
        where: { companyId, userId: ctx.userId, dueAt: { gte: from, lte: to }, type: { not: 'STATUS_CHANGE' } },
        orderBy: { dueAt: 'asc' },
        select: { id: true, type: true, subject: true, dueAt: true, completedAt: true, leadId: true, customerId: true, dealId: true },
      }),
      ctx.permissions.has('invoice:read')
        ? this.prisma.invoice.findMany({
            where: { companyId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: { gte: from, lte: to } },
            orderBy: { dueDate: 'asc' },
            select: { id: true, number: true, dueDate: true, total: true, amountPaid: true, customer: { select: { name: true } } },
          })
        : Promise.resolve([]),
    ]);

    return {
      events: events.map((e) => this.shape(ctx, e)),
      followUps,
      invoicesDue: invoices.map((i) => ({ id: i.id, number: i.number, dueDate: i.dueDate, customer: i.customer.name, balance: i.total.minus(i.amountPaid).toFixed(2) })),
    };
  }

  async create(ctx: RequestCtx, dto: CreateEventDto) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.checkTimes(startsAt, endsAt);
    const attendeeIds = [...new Set(dto.attendeeIds ?? [])].filter((id) => id !== ctx.userId);
    await this.assertMembers(ctx, attendeeIds);
    const event = await this.prisma.calendarEvent.create({
      data: {
        companyId: ctx.companyId!, createdById: ctx.userId, title: dto.title, description: dto.description, location: dto.location, kind: dto.kind,
        startsAt, endsAt, allDay: dto.allDay ?? false, shared: dto.shared ?? false,
        attendees: { create: attendeeIds.map((userId) => ({ userId })) },
      },
      include: EVENT_INCLUDE,
    });
    await this.notifications.notify(ctx.companyId!, attendeeIds, {
      type: 'calendar_invite', title: `Invitation: ${event.title}`, body: `${fmtWhen(startsAt)}${event.location ? ` · ${event.location}` : ''}`, link: '/calendar',
    });
    await this.audit.log(ctx, 'create', 'calendar_event', event.id);
    return this.shape(ctx, event);
  }

  private async editable(ctx: RequestCtx, id: string) {
    const event = await this.prisma.calendarEvent.findFirst({ where: { AND: [{ id }, this.visible(ctx)] }, include: EVENT_INCLUDE });
    if (!event) throw new NotFoundException('Event not found');
    if (event.createdById !== ctx.userId && !ctx.permissions.has('calendar:manage_settings')) throw new ForbiddenException('Only the organiser can change this event');
    return event;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateEventDto) {
    const existing = await this.editable(ctx, id);
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
    this.checkTimes(startsAt, endsAt);
    const currentIds = existing.attendees.map((a) => a.user.id);
    const nextIds = dto.attendeeIds ? [...new Set(dto.attendeeIds)].filter((x) => x !== existing.createdById) : currentIds;
    await this.assertMembers(ctx, nextIds);
    const rescheduled = startsAt.getTime() !== existing.startsAt.getTime();

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.attendeeIds) {
        await tx.calendarAttendee.deleteMany({ where: { eventId: id } });
        await tx.calendarAttendee.createMany({ data: nextIds.map((userId) => ({ eventId: id, userId })) });
      }
      return tx.calendarEvent.update({
        where: { id },
        data: {
          title: dto.title, description: dto.description, location: dto.location, kind: dto.kind, startsAt, endsAt, allDay: dto.allDay, shared: dto.shared,
          ...(rescheduled ? { reminderSentAt: null } : {}),
        },
        include: EVENT_INCLUDE,
      });
    });
    const added = nextIds.filter((x) => !currentIds.includes(x));
    await this.notifications.notify(ctx.companyId!, added, { type: 'calendar_invite', title: `Invitation: ${updated.title}`, body: fmtWhen(startsAt), link: '/calendar' }, { exclude: ctx.userId });
    if (rescheduled) {
      await this.notifications.notify(ctx.companyId!, currentIds.filter((x) => nextIds.includes(x)), { type: 'calendar_update', title: `Rescheduled: ${updated.title}`, body: `Now ${fmtWhen(startsAt)}`, link: '/calendar' }, { exclude: ctx.userId });
    }
    await this.audit.log(ctx, 'update', 'calendar_event', id);
    return this.shape(ctx, updated);
  }

  async remove(ctx: RequestCtx, id: string) {
    const existing = await this.editable(ctx, id);
    await this.prisma.calendarEvent.delete({ where: { id } });
    await this.notifications.notify(ctx.companyId!, existing.attendees.map((a) => a.user.id), { type: 'calendar_update', title: `Cancelled: ${existing.title}`, body: fmtWhen(existing.startsAt), link: '/calendar' }, { exclude: ctx.userId });
    await this.audit.log(ctx, 'delete', 'calendar_event', id);
  }
}
