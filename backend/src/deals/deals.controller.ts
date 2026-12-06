import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CreateDealDto, ListDealsQuery, MoveDealDto, UpdateDealDto } from './deals.dto';
import { DealsService } from './deals.service';

@Controller('deals')
export class DealsController {
  constructor(private deals: DealsService) {}

  @Perms('deal:read') @Get()
  list(@Ctx() ctx: RequestCtx, @Query() q: ListDealsQuery) {
    return this.deals.list(ctx, q);
  }

  @Perms('deal:read') @Get('board')
  board(@Ctx() ctx: RequestCtx, @Query('pipelineId') pipelineId?: string) {
    return this.deals.board(ctx, pipelineId);
  }

  @Perms('deal:export') @Get('export') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="deals.csv"')
  export(@Ctx() ctx: RequestCtx, @Query() q: ListDealsQuery) {
    return this.deals.exportCsv(ctx, q);
  }

  @Perms('deal:read') @Get(':id')
  get(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.deals.get(ctx, id);
  }

  @Perms('deal:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateDealDto) {
    return this.deals.create(ctx, dto);
  }

  @Perms('deal:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDealDto) {
    return this.deals.update(ctx, id, dto);
  }

  @Perms('deal:update') @Patch(':id/stage')
  move(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveDealDto) {
    return this.deals.move(ctx, id, dto);
  }

  @Perms('deal:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.deals.remove(ctx, id);
  }
}
