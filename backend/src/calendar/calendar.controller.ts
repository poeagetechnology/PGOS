import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CalendarQuery, CreateEventDto, UpdateEventDto } from './calendar.dto';
import { CalendarService } from './calendar.service';

@Controller('calendar')
export class CalendarController {
  constructor(private calendar: CalendarService) {}

  @Perms('calendar:read') @Get()
  feed(@Ctx() ctx: RequestCtx, @Query() q: CalendarQuery) {
    return this.calendar.feed(ctx, q.from, q.to);
  }

  @Perms('calendar:create') @Post('events')
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateEventDto) {
    return this.calendar.create(ctx, dto);
  }

  @Perms('calendar:update') @Patch('events/:id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEventDto) {
    return this.calendar.update(ctx, id, dto);
  }

  @Perms('calendar:delete') @Delete('events/:id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.calendar.remove(ctx, id);
  }
}
