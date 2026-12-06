import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Authed, Ctx, Public, RequestCtx } from '../common/decorators';
import { loadEnv } from '../common/env';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto';
import { AuthService } from './auth.service';

const COOKIE = 'pg_rt';

@Controller('auth')
export class AuthController {
  private env = loadEnv();
  constructor(private auth: AuthService) {}

  private setCookie(res: Response, token: string, expires: Date) {
    res.cookie(COOKIE, token, {
      httpOnly: true,
      secure: this.env.cookieSecure,
      sameSite: this.env.cookieSameSite,
      path: '/api/auth',
      expires,
    });
  }

  // Cookie-authenticated endpoints require a custom header, which cross-site forms cannot send (CSRF defence).
  private requireCsrfHeader(req: Request) {
    if (req.headers['x-requested-with'] !== 'XMLHttpRequest') throw new ForbiddenException('Missing X-Requested-With header');
  }

  @Public()
  @Throttle({ default: { limit: process.env.NODE_ENV === 'test' ? 10_000 : 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.login(dto.email, dto.password, req.ip);
    this.setCookie(res, tokens.refreshToken, tokens.refreshExpiresAt);
    return { accessToken: tokens.accessToken, ...(await this.auth.profile(user.id)) };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireCsrfHeader(req);
    const { user, tokens } = await this.auth.refresh(req.cookies?.[COOKIE]);
    this.setCookie(res, tokens.refreshToken, tokens.refreshExpiresAt);
    return { accessToken: tokens.accessToken, ...(await this.auth.profile(user.id)) };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireCsrfHeader(req);
    await this.auth.logout(req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, { path: '/api/auth' });
  }

  @Authed()
  @Get('me')
  me(@Ctx() ctx: RequestCtx) {
    return this.auth.profile(ctx.userId);
  }

  @Public()
  @Throttle({ default: { limit: process.env.NODE_ENV === 'test' ? 10_000 : 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(200)
  async forgot(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
    return { message: 'If the account exists, reset instructions have been issued.' };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(200)
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto.token, dto.newPassword);
    return { message: 'Password updated. Please sign in.' };
  }

  @Authed()
  @Post('change-password')
  @HttpCode(200)
  async change(@Ctx() ctx: RequestCtx, @Body() dto: ChangePasswordDto) {
    await this.auth.changePassword(ctx.userId, dto.currentPassword, dto.newPassword);
    return { message: 'Password changed. Please sign in again.' };
  }
}
