import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { DEFAULT_STAGES } from './default-pipeline';
import { CreatePipelineDto, CreateStageDto, UpdatePipelineDto, UpdateStageDto } from './pipelines.dto';

@Injectable()
export class PipelinesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  list(ctx: RequestCtx) {
    return this.prisma.pipeline.findMany({
      where: { companyId: ctx.companyId! },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { stages: { orderBy: { position: 'asc' } } },
    });
  }

  private async mustFind(ctx: RequestCtx, id: string) {
    const p = await this.prisma.pipeline.findFirst({ where: { id, companyId: ctx.companyId! } });
    if (!p) throw new NotFoundException('Pipeline not found');
    return p;
  }

  async create(ctx: RequestCtx, dto: CreatePipelineDto) {
    const pipeline = await this.prisma.pipeline.create({
      data: { companyId: ctx.companyId!, name: dto.name, stages: { create: DEFAULT_STAGES.map((s, i) => ({ ...s, position: i })) } },
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    await this.audit.log(ctx, 'create', 'pipeline', pipeline.id);
    return pipeline;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdatePipelineDto) {
    await this.mustFind(ctx, id);
    const result = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) await tx.pipeline.updateMany({ where: { companyId: ctx.companyId! }, data: { isDefault: false } });
      return tx.pipeline.update({ where: { id }, data: dto });
    });
    await this.audit.log(ctx, 'update', 'pipeline', id, { ...dto });
    return result;
  }

  async remove(ctx: RequestCtx, id: string) {
    const p = await this.mustFind(ctx, id);
    if (p.isDefault) throw new BadRequestException('The default pipeline cannot be deleted');
    if (await this.prisma.deal.count({ where: { pipelineId: id } })) throw new BadRequestException('Pipeline still has deals');
    await this.prisma.pipeline.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'pipeline', id);
  }

  async addStage(ctx: RequestCtx, pipelineId: string, dto: CreateStageDto) {
    await this.mustFind(ctx, pipelineId);
    const stage = await this.prisma.$transaction(async (tx) => {
      const count = await tx.pipelineStage.count({ where: { pipelineId } });
      const position = Math.min(dto.position ?? count, count);
      await tx.pipelineStage.updateMany({ where: { pipelineId, position: { gte: position } }, data: { position: { increment: 1 } } });
      return tx.pipelineStage.create({
        data: { pipelineId, name: dto.name, kind: dto.kind ?? 'OPEN', probability: dto.probability ?? 0, position },
      });
    });
    await this.audit.log(ctx, 'create', 'pipeline_stage', stage.id);
    return stage;
  }

  async updateStage(ctx: RequestCtx, pipelineId: string, stageId: string, dto: UpdateStageDto) {
    await this.mustFind(ctx, pipelineId);
    const stage = await this.prisma.pipelineStage.findFirst({ where: { id: stageId, pipelineId } });
    if (!stage) throw new NotFoundException('Stage not found');
    const { position, ...rest } = dto;
    await this.prisma.$transaction(async (tx) => {
      if (position !== undefined && position !== stage.position) {
        const max = (await tx.pipelineStage.count({ where: { pipelineId } })) - 1;
        const target = Math.min(position, max);
        if (target > stage.position) {
          await tx.pipelineStage.updateMany({ where: { pipelineId, position: { gt: stage.position, lte: target } }, data: { position: { decrement: 1 } } });
        } else {
          await tx.pipelineStage.updateMany({ where: { pipelineId, position: { gte: target, lt: stage.position } }, data: { position: { increment: 1 } } });
        }
        await tx.pipelineStage.update({ where: { id: stageId }, data: { position: target } });
      }
      await tx.pipelineStage.update({ where: { id: stageId }, data: rest });
    });
    await this.audit.log(ctx, 'update', 'pipeline_stage', stageId, { ...dto });
    return this.prisma.pipelineStage.findUnique({ where: { id: stageId } });
  }

  async removeStage(ctx: RequestCtx, pipelineId: string, stageId: string) {
    await this.mustFind(ctx, pipelineId);
    const stage = await this.prisma.pipelineStage.findFirst({ where: { id: stageId, pipelineId } });
    if (!stage) throw new NotFoundException('Stage not found');
    if (await this.prisma.deal.count({ where: { stageId } })) throw new BadRequestException('Move the deals out of this stage first');
    await this.prisma.$transaction([
      this.prisma.pipelineStage.delete({ where: { id: stageId } }),
      this.prisma.pipelineStage.updateMany({ where: { pipelineId, position: { gt: stage.position } }, data: { position: { decrement: 1 } } }),
    ]);
    await this.audit.log(ctx, 'delete', 'pipeline_stage', stageId);
  }
}
