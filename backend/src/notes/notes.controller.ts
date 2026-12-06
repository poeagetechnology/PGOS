import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../common/audit.service';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { CreateNoteDto, ListNotesQuery, UpdateNoteDto } from './notes.dto';

const INCLUDE = { author: { select: { id: true, name: true } } } as const;

@Injectable()
export class NotesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private visible(ctx: RequestCtx): Prisma.NoteWhereInput {
    return { companyId: ctx.companyId!, OR: [{ authorId: ctx.userId }, { shared: true }] };
  }

  private shape<T extends { authorId: string }>(ctx: RequestCtx, n: T) {
    return { ...n, canEdit: n.authorId === ctx.userId || ctx.permissions.has('note:manage_settings') };
  }

  async list(ctx: RequestCtx, q: ListNotesQuery) {
    const and: Prisma.NoteWhereInput[] = [this.visible(ctx)];
    if (q.scope === 'mine') and.push({ authorId: ctx.userId });
    if (q.scope === 'shared') and.push({ shared: true });
    if (q.q) and.push({ OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { body: { contains: q.q, mode: 'insensitive' } }, { tags: { has: q.q.toLowerCase() } }] });
    const notes = await this.prisma.note.findMany({ where: { AND: and }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }], take: 200, include: INCLUDE });
    return notes.map((n) => this.shape(ctx, n));
  }

  private async editable(ctx: RequestCtx, id: string) {
    const note = await this.prisma.note.findFirst({ where: { AND: [{ id }, this.visible(ctx)] } });
    if (!note) throw new NotFoundException('Note not found');
    if (note.authorId !== ctx.userId && !ctx.permissions.has('note:manage_settings')) throw new ForbiddenException('Only the author can change this note');
    return note;
  }

  private tags = (t?: string[]) => (t ? [...new Set(t.map((x) => x.trim().toLowerCase()).filter(Boolean))] : undefined);

  async create(ctx: RequestCtx, dto: CreateNoteDto) {
    const note = await this.prisma.note.create({
      data: { companyId: ctx.companyId!, authorId: ctx.userId, title: dto.title, body: dto.body ?? '', color: dto.color, pinned: dto.pinned ?? false, shared: dto.shared ?? false, tags: this.tags(dto.tags) ?? [] },
      include: INCLUDE,
    });
    await this.audit.log(ctx, 'create', 'note', note.id);
    return this.shape(ctx, note);
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateNoteDto) {
    await this.editable(ctx, id);
    const note = await this.prisma.note.update({ where: { id }, data: { ...dto, tags: this.tags(dto.tags) }, include: INCLUDE });
    await this.audit.log(ctx, 'update', 'note', id);
    return this.shape(ctx, note);
  }

  async remove(ctx: RequestCtx, id: string) {
    await this.editable(ctx, id);
    await this.prisma.note.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'note', id);
  }
}

@Controller('notes')
export class NotesController {
  constructor(private notes: NotesService) {}

  @Perms('note:read') @Get()
  list(@Ctx() ctx: RequestCtx, @Query() q: ListNotesQuery) {
    return this.notes.list(ctx, q);
  }

  @Perms('note:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateNoteDto) {
    return this.notes.create(ctx, dto);
  }

  @Perms('note:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNoteDto) {
    return this.notes.update(ctx, id, dto);
  }

  @Perms('note:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.notes.remove(ctx, id);
  }
}
