import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Ctx, OrgScope, Perms, RequestCtx } from '../common/decorators';
import { CreateCompanyDto, UpdateBrandingDto, UpdateCompanyDto } from './companies.dto';
import { CompaniesService } from './companies.service';

@Controller()
export class CompaniesController {
  constructor(private companies: CompaniesService) {}

  @OrgScope() @Perms('company:read')
  @Get('companies')
  list(@Ctx() ctx: RequestCtx) {
    return this.companies.list(ctx);
  }

  @OrgScope() @Perms('company:create')
  @Post('companies')
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateCompanyDto) {
    return this.companies.create(ctx, dto);
  }

  @OrgScope() @Perms('company:update')
  @Patch('companies/:id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCompanyDto) {
    return this.companies.update(ctx, id, dto);
  }

  @OrgScope() @Perms('company:delete')
  @Delete('companies/:id')
  @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.companies.remove(ctx, id);
  }

  // Current company (selected by X-Company-Id)
  @Perms('company:read')
  @Get('company')
  current(@Ctx() ctx: RequestCtx) {
    return this.companies.current(ctx);
  }

  @Perms('company:update')
  @Patch('company')
  updateCurrent(@Ctx() ctx: RequestCtx, @Body() dto: UpdateBrandingDto) {
    return this.companies.updateCurrent(ctx, dto);
  }

  @Perms('company:manage_settings')
  @Post('company/rotate-enquiry-key')
  @HttpCode(200)
  rotate(@Ctx() ctx: RequestCtx) {
    return this.companies.rotateEnquiryKey(ctx);
  }
}
