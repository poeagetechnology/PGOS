import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuditService } from '../common/audit.service';
import { loadEnv } from '../common/env';
import { PrismaService } from '../common/prisma.service';

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class AuthService {
  private env = loadEnv();
  private logger = new Logger('Auth');

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
  ) {}

  private async issueTokens(userId: string, familyId: string = randomUUID()) {
    const accessToken = await this.jwt.signAsync({ sub: userId });
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + this.env.refreshTtlDays * 86_400_000);
    await this.prisma.refreshToken.create({
      data: { userId, familyId, tokenHash: sha256(refreshToken), expiresAt },
    });
    return { accessToken, refreshToken, refreshExpiresAt: expiresAt };
  }

  async login(email: string, password: string, ip?: string) {
    const user = await this.prisma.user.findFirst({ where: { email: email.toLowerCase(), deletedAt: null } });
    const hash = user?.passwordHash ?? DUMMY_HASH;
    const ok = await bcrypt.compare(password, hash);
    const unauthorized = new UnauthorizedException('Invalid email or password');

    if (!user) throw unauthorized;
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException('Account temporarily locked. Try again later.');
    }
    if (!ok) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLogins: failed >= MAX_FAILED ? 0 : failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      await this.audit.log({ orgId: user.orgId, userId: user.id, ip }, 'login_failed', 'user', user.id);
      throw unauthorized;
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Account suspended');

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit.log({ orgId: user.orgId, userId: user.id, ip }, 'login', 'user', user.id);
    return { user, tokens: await this.issueTokens(user.id) };
  }

  async refresh(token: string | undefined) {
    if (!token) throw new UnauthorizedException('Missing refresh token');
    const record = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record) throw new UnauthorizedException('Invalid refresh token');
    if (record.revokedAt) {
      // A rotated token was presented again: assume theft and revoke the whole family.
      await this.prisma.refreshToken.updateMany({
        where: { familyId: record.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (record.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');

    const user = await this.prisma.user.findFirst({ where: { id: record.userId, deletedAt: null, status: 'ACTIVE' } });
    if (!user) throw new UnauthorizedException('Account not available');

    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) throw new UnauthorizedException('Refresh token reuse detected');
    return { user, tokens: await this.issueTokens(user.id, record.familyId) };
  }

  async logout(token: string | undefined) {
    if (!token) return;
    const record = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (record) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: record.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  /** Profile plus every company the user can access with the permissions they hold there. */
  async profile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        orgId: true,
        userRoles: {
          select: {
            companyId: true,
            role: { select: { key: true, name: true, permissions: { select: { permission: { select: { key: true } } } } } },
          },
        },
      },
    });
    const companies = await this.prisma.company.findMany({
      where: { orgId: user.orgId, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, brandColor: true, logoUrl: true, status: true },
    });
    const orgRoles = user.userRoles.filter((r) => r.companyId === null);
    const memberships = companies
      .map((company) => {
        const roles = [...orgRoles, ...user.userRoles.filter((r) => r.companyId === company.id)];
        const permissions = [...new Set(roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)))];
        return { company, roles: roles.map((r) => ({ key: r.role.key, name: r.role.name })), permissions };
      })
      .filter((m) => m.roles.length > 0);
    return {
      user: { id: user.id, name: user.name, email: user.email },
      orgPermissions: [...new Set(orgRoles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)))],
      memberships,
    };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findFirst({ where: { email: email.toLowerCase(), deletedAt: null, status: 'ACTIVE' } });
    if (!user) return;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
    });
    // Email delivery is not configured yet; outside production the token is written to the server log.
    if (!this.env.isProd) this.logger.warn(`SMTP not configured. Password reset token for ${user.email}: ${token}`);
    await this.audit.log({ orgId: user.orgId, userId: user.id }, 'password_reset_requested', 'user', user.id);
  }

  async resetPassword(token: string, newPassword: string) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Reset token is invalid or expired');
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { passwordHash, failedLogins: 0, lockedUntil: null } }),
      this.prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ orgId: record.user.orgId, userId: record.userId }, 'password_reset', 'user', record.userId);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(newPassword, 12) } }),
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ orgId: user.orgId, userId }, 'password_changed', 'user', userId);
  }
}
