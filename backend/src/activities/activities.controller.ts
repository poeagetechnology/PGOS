import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CreateActivityDto, ListActivitiesQuery, UpdateActivityDto } from './activities.dto';
import { ActivitiesService } from './activities.service';

@Controller('activities')
export class ActivitiesController {
  constructor(private activities: ActivitiesService) {}

  @Perms('activity:read') @Get()
  list(@Ctx() ctx: RequestCtx, @Query() q: ListActivitiesQuery) {
    return this.activities.list(ctx, q);
  }

  @Perms('activity:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateActivityDto) {
    return this.activities.create(ctx, dto);
  }

  @Perms('activity:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateActivityDto) {
    return this.activities.update(ctx, id, dto);
  }

  @Perms('activity:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.remove(ctx, id);
  }
}
