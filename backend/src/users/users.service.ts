import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { CreateOrgUserDto, CreateUserDto, UpdateUserDto } from './users.dto';

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  listRoles() {
    return this.prisma.role.findMany({
      orderBy: { name: 'asc' },
      select: { key: true, name: true, description: true, orgWide: true, permissions: { select: { permission: { select: { key: true } } } } },
    }).then((roles) =>
      roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permission.key).sort() })),
    );
  }

  async list(ctx: RequestCtx) {
    const users = await this.prisma.user.findMany({
      where: {
        orgId: ctx.orgId,
        deletedAt: null,
        userRoles: { some: { OR: [{ companyId: ctx.companyId }, { companyId: null }] } },
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        userRoles: {
          where: { OR: [{ companyId: ctx.companyId }, { companyId: null }] },
          select: { companyId: true, role: { select: { key: true, name: true } } },
        },
      },
    });
    return users.map((u) => ({ ...u, userRoles: undefined, roles: u.userRoles.map((r) => ({ ...r.role, orgWide: r.companyId === null })) }));
  }

  /** Create in the caller's current company. */
  createInCompany(ctx: RequestCtx, dto: CreateUserDto) {
    return this.create(ctx, dto, ctx.companyId!);
  }

  /** Create from org scope: org-wide roles need no company, other roles need one. */
  async createInOrg(ctx: RequestCtx, dto: CreateOrgUserDto) {
    const role = await this.findRole(dto.roleKey);
    let companyId: string | null = null;
    if (!role.orgWide) {
      if (!dto.companyId) throw new BadRequestException('companyId is required for company-level roles');
      const company = await this.prisma.company.findFirst({ where: { id: dto.companyId, orgId: ctx.orgId, deletedAt: null } });
      if (!company) throw new NotFoundException('Company not found');
      companyId = company.id;
    }
    return this.create(ctx, dto, companyId);
  }

  private async findRole(key: string) {
    const role = await this.prisma.role.findUnique({
      where: { key },
      include: { permissions: { include: { permission: true } } },
    });
    if (!role) throw new BadRequestException('Unknown role');
    return role;
  }

  // Callers can only hand out roles whose permissions they already hold (no privilege escalation).
  private assertCanGrant(ctx: RequestCtx, role: { key: string; orgWide: boolean; permissions: { permission: { key: string } }[] }, companyScoped: boolean) {
    if (companyScoped && role.orgWide) throw new ForbiddenException('Org-wide roles cannot be granted here');
    for (const p of role.permissions) {
      if (!ctx.permissions.has(p.permission.key)) throw new ForbiddenException('Cannot grant a role with permissions you do not hold');
    }
  }

  private async create(ctx: RequestCtx, dto: CreateUserDto, companyId: string | null) {
    const role = await this.findRole(dto.roleKey);
    this.assertCanGrant(ctx, role, companyId !== null && ctx.companyId !== undefined);
    const email = dto.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('Email already registered');

    const user = await this.prisma.user.create({
      data: {
        orgId: ctx.orgId,
        email,
        name: dto.name,
        passwordHash: await bcrypt.hash(dto.password, 12),
        userRoles: { create: { roleId: role.id, companyId } },
      },
      select: { id: true, name: true, email: true, status: true },
    });
    await this.audit.log({ ...ctx, companyId: companyId ?? undefined }, 'create', 'user', user.id, { role: role.key });
    return user;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateUserDto) {
    const target = await this.memberOrFail(ctx, id);
    if (id === ctx.userId && dto.status === 'SUSPENDED') throw new BadRequestException('You cannot suspend yourself');

    let role: Awaited<ReturnType<UsersService['findRole']>> | undefined;
    if (dto.roleKey) {
      role = await this.findRole(dto.roleKey);
      this.assertCanGrant(ctx, role, true);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { name: dto.name, status: dto.status } });
      if (role) {
        await tx.userRole.deleteMany({ where: { userId: id, companyId: ctx.companyId } });
        await tx.userRole.create({ data: { userId: id, roleId: role.id, companyId: ctx.companyId } });
      }
      if (dto.status === 'SUSPENDED') {
        await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
    });
    await this.audit.log(ctx, 'update', 'user', id, { ...dto });
    return { id: target.id };
  }

  async remove(ctx: RequestCtx, id: string) {
    if (id === ctx.userId) throw new BadRequestException('You cannot remove yourself');
    await this.memberOrFail(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: id, companyId: ctx.companyId } });
      const remaining = await tx.userRole.count({ where: { userId: id } });
      if (remaining === 0) {
        await tx.user.update({ where: { id }, data: { deletedAt: new Date(), status: 'SUSPENDED' } });
        await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
    });
    await this.audit.log(ctx, 'delete', 'user', id);
  }

  // Company-scoped admins may only touch users that belong to their company and hold no org-wide role.
  private async memberOrFail(ctx: RequestCtx, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, orgId: ctx.orgId, deletedAt: null, userRoles: { some: { companyId: ctx.companyId } } },
      include: { userRoles: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.userRoles.some((r) => r.companyId === null)) throw new ForbiddenException('Org-wide users cannot be modified here');
    return user;
  }
}
