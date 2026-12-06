import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBooleanString, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { NotificationsService } from './notifications.service';

class ListQuery {
  @IsOptional() @IsBooleanString() unread?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

// An empty permission list means "any member of the selected company": everyone gets their own inbox.
@Controller('notifications')
export class NotificationsController {
  constructor(private notifications: NotificationsService) {}

  @Perms() @Get()
  async list(@Ctx() ctx: RequestCtx, @Query() q: ListQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const [items, total] = await this.notifications.list(ctx.companyId!, ctx.userId, { unread: q.unread === 'true', page, pageSize });
    return { items, total, page, pageSize };
  }

  @Perms() @Get('unread-count')
  async unread(@Ctx() ctx: RequestCtx) {
    return { count: await this.notifications.unreadCount(ctx.companyId!, ctx.userId) };
  }

  @Perms() @Post('read-all') @HttpCode(200)
  readAll(@Ctx() ctx: RequestCtx) {
    return this.notifications.markAllRead(ctx.companyId!, ctx.userId);
  }

  @Perms() @Post(':id/read') @HttpCode(200)
  read(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(ctx.companyId!, ctx.userId, id);
  }

  @Perms() @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.remove(ctx.companyId!, ctx.userId, id);
  }
}
