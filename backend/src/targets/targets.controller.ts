import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CreateTargetDto, UpdateTargetDto } from './targets.dto';
import { TargetsService } from './targets.service';

@Controller('targets')
export class TargetsController {
  constructor(private targets: TargetsService) {}

  @Perms('target:read') @Get()
  list(@Ctx() ctx: RequestCtx) {
    return this.targets.list(ctx);
  }

  @Perms('target:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateTargetDto) {
    return this.targets.create(ctx, dto);
  }

  @Perms('target:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTargetDto) {
    return this.targets.update(ctx, id, dto);
  }

  @Perms('target:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.targets.remove(ctx, id);
  }
}
