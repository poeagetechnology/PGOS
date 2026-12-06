import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestCtx } from './decorators';
import { PrismaService } from './prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(
    ctx: Pick<RequestCtx, 'userId' | 'orgId' | 'companyId' | 'ip'> | { orgId: string; userId?: string; companyId?: string; ip?: string },
    action: string,
    entity: string,
    entityId?: string,
    meta?: Prisma.InputJsonValue,
  ) {
    await this.prisma.auditLog.create({
      data: {
        orgId: ctx.orgId,
        companyId: ctx.companyId ?? null,
        userId: ctx.userId ?? null,
        ip: ctx.ip ?? null,
        action,
        entity,
        entityId: entityId ?? null,
        meta,
      },
    });
  }
}
