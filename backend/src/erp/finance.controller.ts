import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CreateExpenseDto, ListExpensesQuery, SummaryQuery, UpdateExpenseDto } from './finance.dto';
import { FinanceService } from './finance.service';

@Controller()
export class FinanceController {
  constructor(private finance: FinanceService) {}

  @Perms('finance:read') @Get('finance/summary')
  summary(@Ctx() ctx: RequestCtx, @Query() q: SummaryQuery) {
    return this.finance.summary(ctx, q);
  }

  @Perms('expense:read') @Get('expenses')
  list(@Ctx() ctx: RequestCtx, @Query() q: ListExpensesQuery) {
    return this.finance.listExpenses(ctx, q);
  }

  @Perms('expense:export') @Get('expenses/export') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="expenses.csv"')
  export(@Ctx() ctx: RequestCtx, @Query() q: ListExpensesQuery) {
    return this.finance.exportExpenses(ctx, q);
  }

  @Perms('expense:create') @Post('expenses')
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateExpenseDto) {
    return this.finance.createExpense(ctx, dto);
  }

  @Perms('expense:update') @Patch('expenses/:id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateExpenseDto) {
    return this.finance.updateExpense(ctx, id, dto);
  }

  @Perms('expense:delete') @Delete('expenses/:id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.finance.removeExpense(ctx, id);
  }
}
