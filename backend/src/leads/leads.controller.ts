import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { ConvertLeadDto, CreateLeadDto, ImportLeadsDto, ListLeadsQuery, UpdateLeadDto } from './leads.dto';
import { LeadsService } from './leads.service';

@Controller('leads')
export class LeadsController {
  constructor(private leads: LeadsService) {}

  @Perms('lead:read') @Get()
  list(@Ctx() ctx: RequestCtx, @Query() q: ListLeadsQuery) {
    return this.leads.list(ctx, q);
  }

  @Perms('lead:export') @Get('export') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="leads.csv"')
  export(@Ctx() ctx: RequestCtx, @Query() q: ListLeadsQuery) {
    return this.leads.exportCsv(ctx, q);
  }

  @Perms('lead:create') @Post('import') @HttpCode(200)
  import(@Ctx() ctx: RequestCtx, @Body() dto: ImportLeadsDto) {
    return this.leads.importCsv(ctx, dto);
  }

  @Perms('lead:read') @Get(':id')
  get(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.get(ctx, id);
  }

  @Perms('lead:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateLeadDto) {
    return this.leads.create(ctx, dto);
  }

  @Perms('lead:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLeadDto) {
    return this.leads.update(ctx, id, dto);
  }

  @Perms('lead:update', 'customer:create') @Post(':id/convert') @HttpCode(200)
  convert(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertLeadDto) {
    return this.leads.convert(ctx, id, dto);
  }

  @Perms('lead:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.remove(ctx, id);
  }
}
