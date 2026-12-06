import { All, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, BadRequestException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Ctx, Perms, Public, RequestCtx } from '../common/decorators';
import { CreateIntegrationDto, EventsQuery, UpdateIntegrationDto } from './integrations.dto';
import { IntegrationsService } from './integrations.service';

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const isTest = process.env.NODE_ENV === 'test';

@Controller('integrations')
export class IntegrationsController {
  constructor(private integrations: IntegrationsService) {}

  @Perms('integration:read') @Get()
  list(@Ctx() ctx: RequestCtx) { return this.integrations.list(ctx); }

  @Perms('integration:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateIntegrationDto) { return this.integrations.create(ctx, dto); }

  @Perms('integration:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIntegrationDto) { return this.integrations.update(ctx, id, dto); }

  @Perms('integration:update') @Post(':id/rotate') @HttpCode(200)
  rotate(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) { return this.integrations.rotate(ctx, id); }

  @Perms('integration:update') @Post(':id/test') @HttpCode(200)
  test(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) { return this.integrations.sendTest(ctx, id); }

  @Perms('integration:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) { return this.integrations.remove(ctx, id); }

  @Perms('integration:read') @Get(':id/events')
  events(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Query() q: EventsQuery) { return this.integrations.events(ctx, id, q.page ?? 1, q.pageSize ?? 25); }
}

/**
 * Receiver for lead platforms. The secret in the URL identifies the connection (and therefore the company),
 * so nothing else is needed on the platform side. Accepts GET query strings, form posts and JSON.
 */
@Controller('hooks')
export class HooksController {
  constructor(private integrations: IntegrationsService) {}

  @Public()
  @Throttle({ default: { limit: isTest ? 10_000 : 120, ttl: 60_000 } })
  @All(':token')
  @HttpCode(200)
  async receive(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!TOKEN_RE.test(token)) throw new NotFoundException('Unknown webhook');
    const integration = await this.integrations.findByToken(token);
    if (!integration) throw new NotFoundException('Unknown webhook');
    if (!integration.enabled) throw new ForbiddenException('This connection is paused');
    if (!['GET', 'POST', 'PUT'].includes(req.method)) throw new BadRequestException('Use GET or POST');

    const query = req.query as Record<string, unknown>;
    const body = req.body as unknown;
    if (Object.keys(query).length > 100) throw new BadRequestException('Too many parameters');
    const raw = body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0 ? query : Array.isArray(body) ? body : body && typeof body === 'object' ? { ...query, ...(body as object) } : query;

    const summary = await this.integrations.process(integration, raw);
    if (summary.failed > 0 && summary.created + summary.duplicates + summary.ignored === 0) {
      res.status(400);
      return { status: 'rejected', errors: summary.errors.slice(0, 5) };
    }
    // JustDial expects a plain acknowledgement.
    if (integration.provider === 'JUSTDIAL') {
      res.type('text/plain');
      return 'RECEIVED';
    }
    return { status: 'received', ...summary, errors: undefined };
  }
}
