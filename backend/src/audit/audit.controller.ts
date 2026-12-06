import { Controller, Get, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { Ctx, OrgScope, Perms, RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';

class AuditQuery {
  @IsOptional() @IsUUID() companyId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

@Controller()
export class AuditController {
  constructor(private prisma: PrismaService) {}

  private async query(orgId: string, companyId: string | undefined, q: AuditQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where = { orgId, ...(companyId ? { companyId } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.auditLog.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.userId).filter((x): x is string => !!x))] } },
      select: { id: true, name: true },
    });
    return {
      items: items.map((i) => ({ ...i, userName: users.find((u) => u.id === i.userId)?.name ?? null })),
      total, page, pageSize,
    };
  }

  @Perms('audit:read') @Get('audit-logs')
  company(@Ctx() ctx: RequestCtx, @Query() q: AuditQuery) {
    return this.query(ctx.orgId, ctx.companyId, q);
  }

  @OrgScope() @Perms('audit:read') @Get('admin/audit-logs')
  org(@Ctx() ctx: RequestCtx, @Query() q: AuditQuery) {
    return this.query(ctx.orgId, q.companyId, q);
  }
}
