import { Controller, Get, Query } from '@nestjs/common';
import { IsDateString, IsOptional } from 'class-validator';
import { Ctx, OrgScope, Perms, RequestCtx } from '../common/decorators';
import { DashboardService } from './dashboard.service';

class PeriodQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

const period = (q: PeriodQuery) => {
  const to = q.to ? new Date(q.to) : new Date();
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * 86_400_000);
  return { from, to };
};

@Controller()
export class DashboardController {
  constructor(private dashboard: DashboardService) {}

  @Perms('dashboard:read') @Get('dashboard')
  company(@Ctx() ctx: RequestCtx, @Query() q: PeriodQuery) {
    return this.dashboard.company(ctx, period(q));
  }

  @OrgScope() @Perms('group:read') @Get('group/dashboard')
  group(@Ctx() ctx: RequestCtx, @Query() q: PeriodQuery) {
    return this.dashboard.group(ctx, period(q));
  }
}
