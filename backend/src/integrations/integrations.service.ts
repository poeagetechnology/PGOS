import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { LeadsService } from '../leads/leads.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateIntegrationDto, UpdateIntegrationDto } from './integrations.dto';
import { Provider, SOURCE_TAG, extractRecords, mapRecord, samplePayload } from './mappers';

const MAX_PER_COMPANY = 10;
const MAX_RECORDS_PER_CALL = 200;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export interface ProcessSummary { created: number; duplicates: number; ignored: number; failed: number; errors: string[] }

const PUBLIC_FIELDS = { id: true, provider: true, name: true, tokenHint: true, enabled: true, lastEventAt: true, createdAt: true } as const;

@Injectable()
export class IntegrationsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private leads: LeadsService,
    private notifications: NotificationsService,
  ) {}

  private webhookUrl(token: string) {
    const base = process.env.PUBLIC_API_URL?.replace(/\/$/, '');
    return { path: `/api/hooks/${token}`, url: base ? `${base}/api/hooks/${token}` : null };
  }

  async list(ctx: RequestCtx) {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [rows, stats] = await Promise.all([
      this.prisma.integration.findMany({ where: { companyId: ctx.companyId! }, orderBy: { createdAt: 'asc' }, select: PUBLIC_FIELDS }),
      this.prisma.integrationEvent.groupBy({ by: ['integrationId', 'status'], where: { companyId: ctx.companyId!, createdAt: { gte: since } }, _count: true }),
    ]);
    return rows.map((r) => {
      const mine = stats.filter((s) => s.integrationId === r.id);
      const n = (status: string) => mine.find((s) => s.status === status)?._count ?? 0;
      return { ...r, last7Days: { created: n('CREATED'), duplicates: n('DUPLICATE'), failed: n('FAILED') } };
    });
  }

  async create(ctx: RequestCtx, dto: CreateIntegrationDto) {
    if ((await this.prisma.integration.count({ where: { companyId: ctx.companyId! } })) >= MAX_PER_COMPANY) {
      throw new BadRequestException(`You can connect at most ${MAX_PER_COMPANY} sources per company`);
    }
    const token = randomBytes(24).toString('base64url');
    const integration = await this.prisma.integration.create({
      data: { companyId: ctx.companyId!, provider: dto.provider, name: dto.name, tokenHash: hash(token), tokenHint: token.slice(-4), createdById: ctx.userId },
      select: PUBLIC_FIELDS,
    });
    await this.audit.log(ctx, 'create', 'integration', integration.id, { provider: dto.provider });
    return { integration, token, webhook: this.webhookUrl(token) };
  }

  private async mustFind(ctx: RequestCtx, id: string) {
    const i = await this.prisma.integration.findFirst({ where: { id, companyId: ctx.companyId! } });
    if (!i) throw new NotFoundException('Integration not found');
    return i;
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateIntegrationDto) {
    await this.mustFind(ctx, id);
    const integration = await this.prisma.integration.update({ where: { id }, data: dto, select: PUBLIC_FIELDS });
    await this.audit.log(ctx, 'update', 'integration', id, { ...dto });
    return integration;
  }

  async rotate(ctx: RequestCtx, id: string) {
    await this.mustFind(ctx, id);
    const token = randomBytes(24).toString('base64url');
    const integration = await this.prisma.integration.update({ where: { id }, data: { tokenHash: hash(token), tokenHint: token.slice(-4) }, select: PUBLIC_FIELDS });
    await this.audit.log(ctx, 'rotate_key', 'integration', id);
    return { integration, token, webhook: this.webhookUrl(token) };
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.mustFind(ctx, id);
    await this.prisma.integration.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'integration', id);
  }

  async events(ctx: RequestCtx, id: string, page: number, pageSize: number) {
    await this.mustFind(ctx, id);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.integrationEvent.findMany({ where: { integrationId: id }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.integrationEvent.count({ where: { integrationId: id } }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Sends a clearly labelled sample enquiry through exactly the same pipeline as a real one. */
  async sendTest(ctx: RequestCtx, id: string) {
    const integration = await this.mustFind(ctx, id);
    const summary = await this.process(integration, samplePayload(integration.provider));
    await this.audit.log(ctx, 'test', 'integration', id);
    return summary;
  }

  /** Public entry point used by the webhook route. Returns null for an unknown secret. */
  async findByToken(token: string) {
    return this.prisma.integration.findUnique({ where: { tokenHash: hash(token) } });
  }

  async process(integration: { id: string; companyId: string; provider: Provider; name: string; enabled: boolean }, raw: unknown): Promise<ProcessSummary> {
    const records = extractRecords(raw);
    if (records.length === 0) throw new BadRequestException('No lead data found in the request');
    if (records.length > MAX_RECORDS_PER_CALL) throw new BadRequestException(`Send at most ${MAX_RECORDS_PER_CALL} leads per request`);
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: integration.companyId }, select: { orgId: true } });
    const summary: ProcessSummary = { created: 0, duplicates: 0, ignored: 0, failed: 0, errors: [] };
    const log = (status: 'CREATED' | 'DUPLICATE' | 'IGNORED' | 'FAILED', record: unknown, extra: { externalId?: string; leadId?: string; error?: string } = {}) =>
      this.prisma.integrationEvent.create({
        data: {
          integrationId: integration.id, companyId: integration.companyId, status, externalId: extra.externalId ?? null, leadId: extra.leadId ?? null, error: extra.error ?? null,
          payload: JSON.stringify(record).length > 8000 ? { truncated: true } : (record as Prisma.InputJsonValue),
        },
      });

    for (const record of records) {
      const mapped = mapRecord(integration.provider, record);
      if (!mapped.data) {
        summary.failed++;
        summary.errors.push(mapped.error ?? 'Could not read the lead');
        await log('FAILED', record, { externalId: mapped.externalId, error: mapped.error });
        continue;
      }
      try {
        if (mapped.externalId) {
          const seen = await this.prisma.integrationEvent.findFirst({
            where: { integrationId: integration.id, externalId: mapped.externalId, status: { in: ['CREATED', 'DUPLICATE'] } },
            select: { leadId: true },
          });
          if (seen) {
            summary.ignored++;
            await log('IGNORED', record, { externalId: mapped.externalId, leadId: seen.leadId ?? undefined });
            continue;
          }
        }
        const result = await this.leads.createFromEnquiry(integration.companyId, company.orgId, { ...mapped.data, source: SOURCE_TAG[integration.provider], consentGiven: true });
        if (result.duplicate) summary.duplicates++;
        else summary.created++;
        await log(result.duplicate ? 'DUPLICATE' : 'CREATED', record, { externalId: mapped.externalId, leadId: result.id });
      } catch (e) {
        summary.failed++;
        const message = e instanceof Error ? e.message : 'Unexpected error';
        summary.errors.push(message);
        await log('FAILED', record, { externalId: mapped.externalId, error: message });
      }
    }

    await this.prisma.integration.update({ where: { id: integration.id }, data: { lastEventAt: new Date() } });
    if (summary.failed > 0) {
      await this.notifications.notifyPermission(integration.companyId, 'integration:manage_settings', {
        type: 'integration_failed', title: `${integration.name}: ${summary.failed} lead${summary.failed > 1 ? 's' : ''} could not be imported`, body: summary.errors[0], link: '/integrations',
      });
    }
    return summary;
  }
}
