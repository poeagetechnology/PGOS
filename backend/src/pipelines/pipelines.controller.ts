import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CreatePipelineDto, CreateStageDto, UpdatePipelineDto, UpdateStageDto } from './pipelines.dto';
import { PipelinesService } from './pipelines.service';

@Controller('pipelines')
export class PipelinesController {
  constructor(private pipelines: PipelinesService) {}

  @Perms('pipeline:read') @Get()
  list(@Ctx() ctx: RequestCtx) {
    return this.pipelines.list(ctx);
  }

  @Perms('pipeline:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreatePipelineDto) {
    return this.pipelines.create(ctx, dto);
  }

  @Perms('pipeline:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePipelineDto) {
    return this.pipelines.update(ctx, id, dto);
  }

  @Perms('pipeline:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.pipelines.remove(ctx, id);
  }

  @Perms('pipeline:update') @Post(':id/stages')
  addStage(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateStageDto) {
    return this.pipelines.addStage(ctx, id, dto);
  }

  @Perms('pipeline:update') @Patch(':id/stages/:stageId')
  updateStage(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('stageId', ParseUUIDPipe) stageId: string, @Body() dto: UpdateStageDto) {
    return this.pipelines.updateStage(ctx, id, stageId, dto);
  }

  @Perms('pipeline:update') @Delete(':id/stages/:stageId') @HttpCode(204)
  removeStage(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('stageId', ParseUUIDPipe) stageId: string) {
    return this.pipelines.removeStage(ctx, id, stageId);
  }
}
