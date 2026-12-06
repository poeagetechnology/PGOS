import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuditService } from '../common/audit.service';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { ColumnDto, CreateBoardDto, CreateCardDto, MoveCardDto, UpdateBoardDto, UpdateCardDto, UpdateColumnDto } from './boards.dto';

const DEFAULT_COLUMNS = ['Ideas', 'Exploring', 'In progress', 'Done'];

@Injectable()
export class BoardsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async list(ctx: RequestCtx) {
    const boards = await this.prisma.board.findMany({
      where: { companyId: ctx.companyId! },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { cards: true } } },
    });
    return boards.map(({ _count, ...b }) => ({ ...b, cardCount: _count.cards, canEdit: b.createdById === ctx.userId || ctx.permissions.has('board:manage_settings') }));
  }

  private async mustFind(ctx: RequestCtx, id: string) {
    const board = await this.prisma.board.findFirst({ where: { id, companyId: ctx.companyId! } });
    if (!board) throw new NotFoundException('Board not found');
    return board;
  }

  private canManage = (ctx: RequestCtx, createdById: string) => createdById === ctx.userId || ctx.permissions.has('board:manage_settings');

  async get(ctx: RequestCtx, id: string) {
    const board = await this.mustFind(ctx, id);
    const [columns, cards] = await Promise.all([
      this.prisma.boardColumn.findMany({ where: { boardId: id }, orderBy: { position: 'asc' } }),
      this.prisma.boardCard.findMany({
        where: { boardId: id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        include: { votes: { select: { userId: true } } },
      }),
    ]);
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(cards.map((c) => c.createdById))] } }, select: { id: true, name: true } });
    const nameOf = new Map(authors.map((a) => [a.id, a.name]));
    return {
      board: { ...board, canEdit: this.canManage(ctx, board.createdById) },
      columns: columns.map((col) => ({
        ...col,
        cards: cards.filter((c) => c.columnId === col.id).map(({ votes, ...c }) => ({
          ...c, voteCount: votes.length, votedByMe: votes.some((v) => v.userId === ctx.userId), createdByName: nameOf.get(c.createdById) ?? null,
          canEdit: this.canManage(ctx, c.createdById),
        })),
      })),
    };
  }

  async create(ctx: RequestCtx, dto: CreateBoardDto) {
    const names = (dto.columns?.length ? dto.columns : DEFAULT_COLUMNS).map((n) => n.trim()).filter(Boolean);
    const board = await this.prisma.board.create({
      data: { companyId: ctx.companyId!, name: dto.name, description: dto.description, createdById: ctx.userId, columns: { create: names.map((name, position) => ({ name, position })) } },
    });
    await this.audit.log(ctx, 'create', 'board', board.id);
    return this.get(ctx, board.id);
  }

  async update(ctx: RequestCtx, id: string, dto: UpdateBoardDto) {
    const board = await this.mustFind(ctx, id);
    if (!this.canManage(ctx, board.createdById)) throw new ForbiddenException('Only the board owner can change it');
    await this.prisma.board.update({ where: { id }, data: dto });
    return this.get(ctx, id);
  }

  async remove(ctx: RequestCtx, id: string) {
    const board = await this.mustFind(ctx, id);
    if (!this.canManage(ctx, board.createdById)) throw new ForbiddenException('Only the board owner can delete it');
    await this.prisma.board.delete({ where: { id } });
    await this.audit.log(ctx, 'delete', 'board', id);
  }

  /* -------------------------------- columns -------------------------------- */

  async addColumn(ctx: RequestCtx, boardId: string, dto: ColumnDto) {
    await this.mustFind(ctx, boardId);
    const count = await this.prisma.boardColumn.count({ where: { boardId } });
    if (count >= 12) throw new BadRequestException('A board can have at most 12 columns');
    return this.prisma.boardColumn.create({ data: { boardId, name: dto.name.trim(), position: count } });
  }

  private async column(ctx: RequestCtx, boardId: string, columnId: string) {
    await this.mustFind(ctx, boardId);
    const col = await this.prisma.boardColumn.findFirst({ where: { id: columnId, boardId } });
    if (!col) throw new NotFoundException('Column not found');
    return col;
  }

  async updateColumn(ctx: RequestCtx, boardId: string, columnId: string, dto: UpdateColumnDto) {
    const col = await this.column(ctx, boardId, columnId);
    await this.prisma.$transaction(async (tx) => {
      if (dto.position !== undefined && dto.position !== col.position) {
        const max = (await tx.boardColumn.count({ where: { boardId } })) - 1;
        const target = Math.min(dto.position, max);
        if (target > col.position) await tx.boardColumn.updateMany({ where: { boardId, position: { gt: col.position, lte: target } }, data: { position: { decrement: 1 } } });
        else await tx.boardColumn.updateMany({ where: { boardId, position: { gte: target, lt: col.position } }, data: { position: { increment: 1 } } });
        await tx.boardColumn.update({ where: { id: columnId }, data: { position: target } });
      }
      if (dto.name) await tx.boardColumn.update({ where: { id: columnId }, data: { name: dto.name.trim() } });
    });
    return this.prisma.boardColumn.findUnique({ where: { id: columnId } });
  }

  async removeColumn(ctx: RequestCtx, boardId: string, columnId: string) {
    const col = await this.column(ctx, boardId, columnId);
    if (await this.prisma.boardCard.count({ where: { columnId } })) throw new BadRequestException('Move or delete the cards in this column first');
    await this.prisma.$transaction([
      this.prisma.boardColumn.delete({ where: { id: columnId } }),
      this.prisma.boardColumn.updateMany({ where: { boardId, position: { gt: col.position } }, data: { position: { decrement: 1 } } }),
    ]);
  }

  /* --------------------------------- cards --------------------------------- */

  private async card(ctx: RequestCtx, boardId: string, cardId: string) {
    await this.mustFind(ctx, boardId);
    const card = await this.prisma.boardCard.findFirst({ where: { id: cardId, boardId } });
    if (!card) throw new NotFoundException('Card not found');
    return card;
  }

  async addCard(ctx: RequestCtx, boardId: string, dto: CreateCardDto) {
    await this.mustFind(ctx, boardId);
    const col = await this.prisma.boardColumn.findFirst({ where: { id: dto.columnId, boardId } });
    if (!col) throw new BadRequestException('Column not found on this board');
    const last = await this.prisma.boardCard.aggregate({ where: { columnId: col.id }, _max: { position: true } });
    const card = await this.prisma.boardCard.create({
      data: { boardId, columnId: col.id, title: dto.title, description: dto.description, color: dto.color, createdById: ctx.userId, position: (last._max.position ?? -1) + 1 },
    });
    await this.audit.log(ctx, 'create', 'board_card', card.id);
    return card;
  }

  async updateCard(ctx: RequestCtx, boardId: string, cardId: string, dto: UpdateCardDto) {
    const card = await this.card(ctx, boardId, cardId);
    if (!this.canManage(ctx, card.createdById)) throw new ForbiddenException('Only the author can edit this card');
    return this.prisma.boardCard.update({ where: { id: cardId }, data: dto });
  }

  /** Anyone on the team can move a card between columns; position is an index within the target column. */
  async moveCard(ctx: RequestCtx, boardId: string, cardId: string, dto: MoveCardDto) {
    const card = await this.card(ctx, boardId, cardId);
    const target = await this.prisma.boardColumn.findFirst({ where: { id: dto.columnId, boardId } });
    if (!target) throw new BadRequestException('Column not found on this board');
    await this.prisma.$transaction(async (tx) => {
      const siblings = await tx.boardCard.findMany({ where: { columnId: target.id, id: { not: cardId } }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true } });
      const index = Math.min(dto.position ?? siblings.length, siblings.length);
      const ordered = [...siblings.map((s) => s.id)];
      ordered.splice(index, 0, cardId);
      await tx.boardCard.update({ where: { id: cardId }, data: { columnId: target.id } });
      for (const [position, id] of ordered.entries()) await tx.boardCard.update({ where: { id }, data: { position } });
    });
    await this.audit.log(ctx, 'move', 'board_card', cardId, { from: card.columnId, to: target.id });
    return { moved: true };
  }

  async removeCard(ctx: RequestCtx, boardId: string, cardId: string) {
    const card = await this.card(ctx, boardId, cardId);
    if (!this.canManage(ctx, card.createdById)) throw new ForbiddenException('Only the author can delete this card');
    await this.prisma.boardCard.delete({ where: { id: cardId } });
  }

  async vote(ctx: RequestCtx, boardId: string, cardId: string) {
    await this.card(ctx, boardId, cardId);
    const key = { cardId_userId: { cardId, userId: ctx.userId } };
    const existing = await this.prisma.boardCardVote.findUnique({ where: key });
    if (existing) await this.prisma.boardCardVote.delete({ where: key });
    else await this.prisma.boardCardVote.create({ data: { cardId, userId: ctx.userId } });
    return { voted: !existing, voteCount: await this.prisma.boardCardVote.count({ where: { cardId } }) };
  }
}

@Controller('boards')
export class BoardsController {
  constructor(private boards: BoardsService) {}

  @Perms('board:read') @Get()
  list(@Ctx() ctx: RequestCtx) { return this.boards.list(ctx); }

  @Perms('board:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateBoardDto) { return this.boards.create(ctx, dto); }

  @Perms('board:read') @Get(':id')
  get(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) { return this.boards.get(ctx, id); }

  @Perms('board:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBoardDto) { return this.boards.update(ctx, id, dto); }

  @Perms('board:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) { return this.boards.remove(ctx, id); }

  @Perms('board:update') @Post(':id/columns')
  addColumn(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ColumnDto) { return this.boards.addColumn(ctx, id, dto); }

  @Perms('board:update') @Patch(':id/columns/:columnId')
  updateColumn(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('columnId', ParseUUIDPipe) columnId: string, @Body() dto: UpdateColumnDto) { return this.boards.updateColumn(ctx, id, columnId, dto); }

  @Perms('board:update') @Delete(':id/columns/:columnId') @HttpCode(204)
  removeColumn(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('columnId', ParseUUIDPipe) columnId: string) { return this.boards.removeColumn(ctx, id, columnId); }

  @Perms('board:create') @Post(':id/cards')
  addCard(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCardDto) { return this.boards.addCard(ctx, id, dto); }

  @Perms('board:update') @Patch(':id/cards/:cardId')
  updateCard(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Body() dto: UpdateCardDto) { return this.boards.updateCard(ctx, id, cardId, dto); }

  @Perms('board:update') @Post(':id/cards/:cardId/move') @HttpCode(200)
  moveCard(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('cardId', ParseUUIDPipe) cardId: string, @Body() dto: MoveCardDto) { return this.boards.moveCard(ctx, id, cardId, dto); }

  @Perms('board:read') @Post(':id/cards/:cardId/vote') @HttpCode(200)
  vote(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('cardId', ParseUUIDPipe) cardId: string) { return this.boards.vote(ctx, id, cardId); }

  @Perms('board:delete') @Delete(':id/cards/:cardId') @HttpCode(204)
  removeCard(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('cardId', ParseUUIDPipe) cardId: string) { return this.boards.removeCard(ctx, id, cardId); }
}
