import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

const LEAD_MINUTES = 15;
const fmtWhen = (d: Date) => d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/**
 * In-process scheduler: once a minute it raises reminders for calendar events, CRM follow-ups and overdue invoices.
 * Each item is flagged after it fires, so it is notified exactly once. Safe to call `runOnce` from tests.
 * Runs inside the API process, so run a single API instance (or move this to a job queue when scaling out).
 */
@Injectable()
export class RemindersService implements OnModuleInit, OnModuleDestroy {
  private logger = new Logger('Reminders');
  private timer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_REMINDERS === 'true') return;
    this.timer = setInterval(() => this.runOnce().catch((e) => this.logger.error(e.message)), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now = new Date()) {
    const soon = new Date(now.getTime() + LEAD_MINUTES * 60_000);
    const counts = { events: 0, followUps: 0, overdueInvoices: 0, cleaned: 0 };

    const events = await this.prisma.calendarEvent.findMany({
      where: { reminderSentAt: null, startsAt: { gt: new Date(now.getTime() - 5 * 60_000), lte: soon } },
      include: { attendees: { select: { userId: true } } },
    });
    for (const e of events) {
      const claimed = await this.prisma.calendarEvent.updateMany({ where: { id: e.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count === 0) continue;
      await this.notifications.notify(e.companyId, [e.createdById, ...e.attendees.map((a) => a.userId)], {
        type: 'calendar_reminder', title: `Starting soon: ${e.title}`, body: `${fmtWhen(e.startsAt)}${e.location ? ` · ${e.location}` : ''}`, link: '/calendar',
      });
      counts.events++;
    }

    const followUps = await this.prisma.activity.findMany({
      where: { reminderSentAt: null, completedAt: null, userId: { not: null }, dueAt: { not: null, lte: soon }, type: { not: 'STATUS_CHANGE' } },
      take: 500,
    });
    for (const a of followUps) {
      const claimed = await this.prisma.activity.updateMany({ where: { id: a.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count === 0) continue;
      const link = a.leadId ? `/leads/${a.leadId}` : a.customerId ? `/customers/${a.customerId}` : '/pipeline';
      await this.notifications.notify(a.companyId, [a.userId], { type: 'followup_due', title: `Follow-up due: ${a.subject}`, body: a.dueAt ? fmtWhen(a.dueAt) : undefined, link });
      counts.followUps++;
    }

    const overdue = await this.prisma.invoice.findMany({
      where: { overdueNotifiedAt: null, status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: { lt: now } },
      include: { customer: { select: { name: true } } },
      take: 500,
    });
    for (const inv of overdue) {
      const claimed = await this.prisma.invoice.updateMany({ where: { id: inv.id, overdueNotifiedAt: null }, data: { overdueNotifiedAt: now } });
      if (claimed.count === 0) continue;
      await this.notifications.notifyPermission(inv.companyId, 'invoice:update', {
        type: 'invoice_overdue', title: `Invoice ${inv.number ?? ''} is overdue`, body: `${inv.customer.name} · balance ₹${inv.total.minus(inv.amountPaid).toFixed(2)}`, link: `/invoices/${inv.id}`,
      });
      counts.overdueInvoices++;
    }

    // Housekeeping: old integration logs and read notifications.
    const logs = await this.prisma.integrationEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 60 * 86_400_000) } } });
    const read = await this.prisma.notification.deleteMany({ where: { readAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } } });
    counts.cleaned = logs.count + read.count;
    return counts;
  }
}
