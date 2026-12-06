import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { createDefaultPipeline } from '../pipelines/default-pipeline';
import { CreateCompanyDto, UpdateBrandingDto, UpdateCompanyDto } from './companies.dto';

const SELECT = {
  id: true,
  name: true,
  slug: true,
  legalName: true,
  gstin: true,
  stateCode: true,
  brandColor: true,
  logoUrl: true,
  website: true,
  status: true,
  enquiryKey: true,
  createdAt: true,
} as const;

@Injectable()
export class CompaniesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  list(ctx: RequestCtx) {
    return this.prisma.company.findMany({
      where: { orgId: ctx.orgId, deletedAt: null },
      orderBy: { name: 'asc' },
      select: SELECT,
    });
  }

  async create(ctx: RequestCtx, dto: CreateCompanyDto) {
    if (await this.prisma.company.findUnique({ where: { slug: dto.slug } })) {
      throw new ConflictException('A company with this slug already exists');
    }
    const company = await this.prisma.$transaction(async (tx) => {
      const created = await tx.company.create({ data: { ...dto, orgId: ctx.orgId }, select: SELECT });
      await createDefaultPipeline(tx, created.id);
      return created;
    });
    await this.audit.log({ ...ctx, companyId: company.id }, 'create', 'company', company.id, { name: company.name });
    return company;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateCompanyDto) {
    await this.mustFind(ctx.orgId, id);
    const company = await this.prisma.company.update({ where: { id }, data: dto, select: SELECT });
    await this.audit.log({ ...ctx, companyId: id }, 'update', 'company', id, { ...dto });
    return company;
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.mustFind(ctx.orgId, id);
    await this.prisma.company.update({ where: { id }, data: { deletedAt: new Date(), status: 'SUSPENDED' } });
    await this.audit.log({ ...ctx, companyId: id }, 'delete', 'company', id);
  }

  async current(ctx: RequestCtx) {
    return this.mustFind(ctx.orgId, ctx.companyId!);
  }

  async updateCurrent(ctx: RequestCtx, dto: UpdateBrandingDto) {
    const company = await this.prisma.company.update({ where: { id: ctx.companyId! }, data: dto, select: SELECT });
    await this.audit.log(ctx, 'update', 'company', ctx.companyId, { ...dto });
    return company;
  }

  async rotateEnquiryKey(ctx: RequestCtx) {
    const company = await this.prisma.company.update({
      where: { id: ctx.companyId! },
      data: { enquiryKey: randomUUID() },
      select: SELECT,
    });
    await this.audit.log(ctx, 'rotate_enquiry_key', 'company', ctx.companyId);
    return company;
  }

  private async mustFind(orgId: string, id: string) {
    const company = await this.prisma.company.findFirst({ where: { id, orgId, deletedAt: null }, select: SELECT });
    if (!company) throw new NotFoundException('Company not found');
    return company;
  }
}
