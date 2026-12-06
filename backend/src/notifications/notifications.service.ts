import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
}

@Injectable()
export class NotificationsService {
  private logger = new Logger('Notifications');

  constructor(private prisma: PrismaService) {}

  /** Active users of the company's organisation who hold `permission` there (directly or via an org-wide role). */
  async usersWithPermission(companyId: string, permission: string): Promise<string[]> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { orgId: true } });
    if (!company) return [];
    const users = await this.prisma.user.findMany({
      where: {
        orgId: company.orgId, deletedAt: null, status: 'ACTIVE',
        userRoles: { some: { OR: [{ companyId }, { companyId: null }], role: { permissions: { some: { permission: { key: permission } } } } } },
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  /** Notification failures must never break the action that triggered them. */
  async notify(companyId: string, userIds: (string | null | undefined)[], input: NotifyInput, opts: { exclude?: string } = {}) {
    try {
      const ids = [...new Set(userIds.filter((id): id is string => !!id && id !== opts.exclude))];
      if (ids.length === 0) return 0;
      const res = await this.prisma.notification.createMany({
        data: ids.map((userId) => ({ companyId, userId, type: input.type, title: input.title.slice(0, 200), body: input.body?.slice(0, 500) ?? null, link: input.link ?? null })),
      });
      return res.count;
    } catch (e) {
      this.logger.error(`Could not create notification: ${(e as Error).message}`);
      return 0;
    }
  }

  async notifyPermission(companyId: string, permission: string, input: NotifyInput, opts: { exclude?: string; also?: (string | null | undefined)[] } = {}) {
    const holders = await this.usersWithPermission(companyId, permission).catch(() => []);
    return this.notify(companyId, [...holders, ...(opts.also ?? [])], input, opts);
  }

  list(companyId: string, userId: string, opts: { unread?: boolean; page: number; pageSize: number }) {
    const where = { companyId, userId, ...(opts.unread ? { readAt: null } : {}) };
    return this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (opts.page - 1) * opts.pageSize, take: opts.pageSize }),
      this.prisma.notification.count({ where }),
    ]);
  }

  unreadCount(companyId: string, userId: string) {
    return this.prisma.notification.count({ where: { companyId, userId, readAt: null } });
  }

  async markRead(companyId: string, userId: string, id: string) {
    const res = await this.prisma.notification.updateMany({ where: { id, companyId, userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: res.count };
  }

  async markAllRead(companyId: string, userId: string) {
    const res = await this.prisma.notification.updateMany({ where: { companyId, userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: res.count };
  }

  async remove(companyId: string, userId: string, id: string) {
    await this.prisma.notification.deleteMany({ where: { id, companyId, userId } });
  }
}
