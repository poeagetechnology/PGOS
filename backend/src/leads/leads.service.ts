import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import { AuditService } from '../common/audit.service';
import { RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { Page, normalizeEmail, normalizePhone, toCsv } from '../common/util';
import { NotificationsService } from '../notifications/notifications.service';
import { ConvertLeadDto, CreateLeadDto, ImportLeadsDto, ListLeadsQuery, UpdateLeadDto } from './leads.dto';

const MAX_IMPORT_ROWS = 5000;
export const TARGET_INDUSTRIES = [
  'hospitals', 'manufacturing', 'education', 'construction', 'retail', 'distributors', 'healthcare', 'real estate', 'it companies',
];

/** Rule-based lead score (0-100): contact completeness, inbound intent and fit. Transparent, no external calls. */
export function scoreLead(l: { email?: string | null; phone?: string | null; businessName?: string | null; message?: string | null; source?: string | null; industry?: string | null; city?: string | null }) {
  let s = 0;
  if (l.email) s += 20;
  if (l.phone) s += 20;
  if (l.businessName) s += 15;
  if ((l.message ?? '').length > 20) s += 15;
  if (['website', 'whatsapp', 'referral'].includes((l.source ?? '').toLowerCase())) s += 20;
  if (l.industry && TARGET_INDUSTRIES.includes(l.industry.toLowerCase())) s += 5;
  if (l.city) s += 5;
  return Math.min(100, s);
}

@Injectable()
export class LeadsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
  ) {}

  private baseWhere(ctx: RequestCtx): Prisma.LeadWhereInput {
    const where: Prisma.LeadWhereInput = { companyId: ctx.companyId!, deletedAt: null };
    if (!ctx.permissions.has('lead:view_all')) where.assignedToId = ctx.userId;
    return where;
  }

  private buildFilter(ctx: RequestCtx, q: ListLeadsQuery): Prisma.LeadWhereInput {
    const where = this.baseWhere(ctx);
    if (q.status) where.status = q.status;
    if (q.source) where.source = q.source;
    if (q.city) where.city = { equals: q.city, mode: 'insensitive' };
    if (q.industry) where.industry = { equals: q.industry, mode: 'insensitive' };
    if (q.assignedToId && ctx.permissions.has('lead:view_all')) where.assignedToId = q.assignedToId;
    if (q.q) {
      where.OR = ['name', 'email', 'phone', 'businessName'].map((f) => ({ [f]: { contains: q.q, mode: 'insensitive' } }));
    }
    return where;
  }

  async list(ctx: RequestCtx, q: ListLeadsQuery): Promise<Page<unknown>> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = this.buildFilter(ctx, q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { assignedTo: { select: { id: true, name: true } } },
      }),
      this.prisma.lead.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async get(ctx: RequestCtx, id: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { ...this.baseWhere(ctx), id },
      include: {
        assignedTo: { select: { id: true, name: true } },
        activities: { orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { id: true, name: true } } } },
      },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async findDuplicate(companyId: string, email?: string | null, phoneNorm?: string | null, excludeId?: string) {
    const or: Prisma.LeadWhereInput[] = [];
    if (email) or.push({ email: { equals: email, mode: 'insensitive' } });
    if (phoneNorm && phoneNorm.length >= 10) or.push({ phoneNorm });
    if (!or.length) return null;
    return this.prisma.lead.findFirst({
      where: { companyId, deletedAt: null, OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true, name: true },
    });
  }

  async assertAssignable(companyId: string, userId: string) {
    const ok = await this.prisma.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
        status: 'ACTIVE',
        userRoles: { some: { OR: [{ companyId }, { companyId: null }] } },
      },
      select: { id: true },
    });
    if (!ok) throw new BadRequestException('Assignee is not an active member of this company');
  }

  /** Least-loaded active Sales Executive in the company, or null when there are none. */
  async pickAssignee(companyId: string): Promise<string | null> {
    const execs = await this.prisma.user.findMany({
      where: { deletedAt: null, status: 'ACTIVE', userRoles: { some: { companyId, role: { key: 'sales_executive' } } } },
      select: { id: true, _count: { select: { assignedLeads: { where: { companyId, deletedAt: null, status: { in: ['NEW', 'CONTACTED', 'QUALIFIED'] } } } } } },
    });
    if (!execs.length) return null;
    execs.sort((a, b) => a._count.assignedLeads - b._count.assignedLeads);
    return execs[0].id;
  }

  async create(ctx: RequestCtx, dto: CreateLeadDto) {
    const { allowDuplicate, ...rest } = dto;
    const email = normalizeEmail(rest.email);
    const phoneNorm = normalizePhone(rest.phone) || null;
    if (!allowDuplicate) {
      const dup = await this.findDuplicate(ctx.companyId!, email, phoneNorm);
      if (dup) throw new ConflictException({ message: 'Possible duplicate lead', duplicateOf: dup });
    }
    if (rest.assignedToId) await this.assertAssignable(ctx.companyId!, rest.assignedToId);
    const lead = await this.prisma.lead.create({
      data: {
        ...rest,
        email,
        phoneNorm,
        source: rest.source ?? 'manual',
        companyId: ctx.companyId!,
        score: scoreLead({ ...rest, source: rest.source ?? 'manual' }),
      },
    });
    await this.audit.log(ctx, 'create', 'lead', lead.id);
    if (lead.assignedToId) {
      await this.notifications.notify(ctx.companyId!, [lead.assignedToId], { type: 'lead_assigned', title: `Lead assigned to you: ${lead.name}`, body: lead.businessName ?? undefined, link: `/leads/${lead.id}` }, { exclude: ctx.userId });
    }
    return lead;
  }

  /** Inbound enquiry (hosted form, website or lead platform): auto-assigned, flagged with consent captured at the source. */
  async createFromEnquiry(companyId: string, orgId: string, data: Omit<CreateLeadDto, 'allowDuplicate' | 'assignedToId'>) {
    const email = normalizeEmail(data.email);
    const phoneNorm = normalizePhone(data.phone) || null;
    const dup = await this.findDuplicate(companyId, email, phoneNorm);
    const source = data.source ?? 'website';
    if (dup) {
      // Repeat enquiry: keep one lead, record the new message on its timeline and tell the owner.
      await this.prisma.activity.create({
        data: { companyId, leadId: dup.id, type: 'NOTE', subject: `Repeat enquiry received via ${source}`, body: data.message ?? null },
      });
      const existing = await this.prisma.lead.findUnique({ where: { id: dup.id }, select: { assignedToId: true } });
      await this.notifications.notify(companyId, [existing?.assignedToId], { type: 'lead_repeat', title: `Repeat enquiry from ${dup.name}`, body: `via ${source}`, link: `/leads/${dup.id}` });
      return { id: dup.id, duplicate: true };
    }
    const assignedToId = await this.pickAssignee(companyId);
    const lead = await this.prisma.lead.create({
      data: { ...data, email, phoneNorm, source, companyId, assignedToId, score: scoreLead({ ...data, source }) },
    });
    await this.audit.log({ orgId, companyId }, 'create', 'lead', lead.id, { via: source });
    const where = `via ${source}${lead.city ? ` · ${lead.city}` : ''}`;
    await this.notifications.notify(companyId, [assignedToId], { type: 'lead_assigned', title: `New lead assigned to you: ${lead.name}`, body: where, link: `/leads/${lead.id}` });
    await this.notifications.notifyPermission(companyId, 'lead:view_all', { type: 'lead_new', title: `New lead: ${lead.name}`, body: assignedToId ? where : `${where} · unassigned`, link: `/leads/${lead.id}` }, { exclude: assignedToId ?? undefined });
    return { id: lead.id, duplicate: false };
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateLeadDto) {
    const existing = await this.get(ctx, id);
    if (dto.status === 'CONVERTED') throw new BadRequestException('Use the convert action to convert a lead');
    if (dto.assignedToId) {
      if (!ctx.permissions.has('lead:view_all')) throw new BadRequestException('You cannot reassign leads');
      await this.assertAssignable(ctx.companyId!, dto.assignedToId);
    }
    const data: Prisma.LeadUpdateInput | Prisma.LeadUncheckedUpdateInput = { ...dto };
    const merged = { ...existing, ...dto };
    if (dto.email !== undefined) data.email = normalizeEmail(dto.email);
    if (dto.phone !== undefined) data.phoneNorm = normalizePhone(dto.phone) || null;
    data.score = scoreLead(merged);

    if (dto.email !== undefined || dto.phone !== undefined) {
      const dup = await this.findDuplicate(ctx.companyId!, normalizeEmail(merged.email), normalizePhone(merged.phone), id);
      if (dup) throw new ConflictException({ message: 'Another lead already uses this email or phone', duplicateOf: dup });
    }
    const lead = await this.prisma.lead.update({ where: { id }, data });
    if (dto.status && dto.status !== existing.status) {
      await this.prisma.activity.create({
        data: { companyId: ctx.companyId!, leadId: id, userId: ctx.userId, type: 'STATUS_CHANGE', subject: `Status: ${existing.status} → ${dto.status}` },
      });
    }
    await this.audit.log(ctx, 'update', 'lead', id, { ...dto });
    if (dto.assignedToId && dto.assignedToId !== existing.assignedToId) {
      await this.notifications.notify(ctx.companyId!, [dto.assignedToId], { type: 'lead_assigned', title: `Lead assigned to you: ${lead.name}`, body: lead.businessName ?? undefined, link: `/leads/${id}` }, { exclude: ctx.userId });
    }
    return lead;
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.get(ctx, id);
    await this.prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log(ctx, 'delete', 'lead', id);
  }

  async convert(ctx: RequestCtx, id: string, dto: ConvertLeadDto) {
    const lead = await this.get(ctx, id);
    if (lead.status === 'CONVERTED') throw new ConflictException('Lead is already converted');
    if (dto.dealValue !== undefined && !/^\d{1,12}(\.\d{1,2})?$/.test(dto.dealValue)) {
      throw new BadRequestException('dealValue must be a decimal amount');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          companyId: ctx.companyId!, name: lead.name, email: lead.email, phone: lead.phone,
          businessName: lead.businessName, industry: lead.industry, city: lead.city, notes: lead.message,
        },
      });
      await tx.lead.update({ where: { id }, data: { status: 'CONVERTED', convertedCustomerId: customer.id } });
      let deal = null;
      if (dto.dealTitle) {
        const pipeline = await tx.pipeline.findFirst({
          where: { companyId: ctx.companyId!, isDefault: true },
          include: { stages: { orderBy: { position: 'asc' }, take: 1 } },
        });
        if (pipeline?.stages[0]) {
          deal = await tx.deal.create({
            data: {
              companyId: ctx.companyId!, pipelineId: pipeline.id, stageId: pipeline.stages[0].id, title: dto.dealTitle,
              value: dto.dealValue ?? '0', customerId: customer.id, leadId: id, ownerId: lead.assignedToId ?? ctx.userId,
            },
          });
        }
      }
      await tx.activity.create({
        data: { companyId: ctx.companyId!, leadId: id, customerId: customer.id, userId: ctx.userId, type: 'STATUS_CHANGE', subject: 'Lead converted to customer' },
      });
      return { customer, deal };
    });
    await this.audit.log(ctx, 'convert', 'lead', id, { customerId: result.customer.id });
    return result;
  }

  async importCsv(ctx: RequestCtx, dto: ImportLeadsDto) {
    let records: Record<string, string>[];
    try {
      records = parse(dto.csv, { columns: (h: string[]) => h.map((x) => x.trim().toLowerCase().replace(/[\s_]/g, '')), skip_empty_lines: true, trim: true, bom: true, relax_column_count: true, relax_quotes: true });
    } catch {
      throw new BadRequestException('Could not parse CSV');
    }
    if (records.length > MAX_IMPORT_ROWS) throw new BadRequestException(`Maximum ${MAX_IMPORT_ROWS} rows per import`);

    const result = { created: 0, duplicates: 0, invalid: [] as { row: number; error: string }[] };
    const seen = new Set<string>();
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const row = i + 2;
      const name = r.name?.slice(0, 120);
      const email = normalizeEmail(r.email);
      const phoneNorm = normalizePhone(r.phone) || null;
      if (!name || name.length < 2) { result.invalid.push({ row, error: 'name is required' }); continue; }
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { result.invalid.push({ row, error: 'invalid email' }); continue; }
      const key = email ?? phoneNorm;
      if ((key && seen.has(key)) || (await this.findDuplicate(ctx.companyId!, email, phoneNorm))) { result.duplicates++; continue; }
      if (key) seen.add(key);
      const source = dto.source ?? r.source?.slice(0, 40) ?? 'import';
      const data = {
        name, email, phone: r.phone?.slice(0, 30) || null, phoneNorm,
        businessName: (r.businessname ?? r.business)?.slice(0, 160) || null,
        industry: r.industry?.slice(0, 80) || null, city: r.city?.slice(0, 80) || null, source,
      };
      await this.prisma.lead.create({ data: { ...data, companyId: ctx.companyId!, consentGiven: dto.consentGiven ?? false, score: scoreLead(data) } });
      result.created++;
    }
    await this.audit.log(ctx, 'import', 'lead', undefined, { created: result.created, duplicates: result.duplicates, invalid: result.invalid.length });
    return result;
  }

  async exportCsv(ctx: RequestCtx, q: ListLeadsQuery) {
    const leads = await this.prisma.lead.findMany({
      where: this.buildFilter(ctx, q),
      orderBy: { createdAt: 'desc' },
      take: 50_000,
      include: { assignedTo: { select: { name: true } } },
    });
    await this.audit.log(ctx, 'export', 'lead', undefined, { count: leads.length });
    return toCsv(
      ['name', 'email', 'phone', 'businessName', 'industry', 'city', 'source', 'status', 'score', 'assignedTo', 'createdAt'],
      leads.map((l) => ({ ...l, assignedTo: l.assignedTo?.name })),
    );
  }
}
