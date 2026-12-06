import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AUTHED, IS_PUBLIC, PERMS, RequestCtx, SCOPE } from './decorators';
import { PrismaService } from './prisma.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard. Fails closed: every route must declare @Public, @Authed or @Perms.
 * Resolves the caller's permissions for the company in X-Company-Id on every request,
 * so suspensions and role changes take effect immediately.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Missing access token');

    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(header.slice(7));
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, orgId: true },
    });
    if (!user) throw new UnauthorizedException('Account not available');

    const perms = this.reflector.getAllAndOverride<string[] | undefined>(PERMS, targets);
    const authed = this.reflector.getAllAndOverride<boolean>(AUTHED, targets);
    if (!perms && !authed) throw new ForbiddenException('Route has no access policy');

    const ctx: RequestCtx = { userId: user.id, orgId: user.orgId, permissions: new Set(), ip: req.ip };
    req.ctx = ctx;
    if (!perms) return true;

    const orgScope = this.reflector.getAllAndOverride<string>(SCOPE, targets) === 'org';
    let companyFilter: { companyId: string | null } | { OR: { companyId: string | null }[] };
    let companySuspended = false;

    if (orgScope) {
      companyFilter = { companyId: null };
    } else {
      const companyId = req.headers['x-company-id'];
      if (typeof companyId !== 'string' || !UUID_RE.test(companyId)) {
        throw new BadRequestException('X-Company-Id header is required');
      }
      const company = await this.prisma.company.findFirst({
        where: { id: companyId, orgId: user.orgId, deletedAt: null },
        select: { id: true, status: true },
      });
      if (!company) throw new ForbiddenException('No access to this company');
      ctx.companyId = company.id;
      companySuspended = company.status !== 'ACTIVE';
      companyFilter = { OR: [{ companyId: null }, { companyId: company.id }] };
    }

    const roles = await this.prisma.userRole.findMany({
      where: { userId: user.id, ...companyFilter },
      select: { role: { select: { permissions: { select: { permission: { select: { key: true } } } } } } },
    });
    for (const r of roles) for (const p of r.role.permissions) ctx.permissions.add(p.permission.key);

    if (roles.length === 0) throw new ForbiddenException('No access to this company');
    // Suspended companies stay reachable only for admins who can manage company settings (to reactivate).
    if (companySuspended && !ctx.permissions.has('company:manage_settings')) {
      throw new ForbiddenException('Company is suspended');
    }
    for (const p of perms) {
      if (!ctx.permissions.has(p)) throw new ForbiddenException(`Missing permission: ${p}`);
    }
    return true;
  }
}
