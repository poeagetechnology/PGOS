import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { ContactDto, CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';
import { CustomersService } from './customers.service';

@Controller('customers')
export class CustomersController {
  constructor(private customers: CustomersService) {}

  @Perms('customer:read') @Get()
  list(@Ctx() ctx: RequestCtx, @Query() q: ListCustomersQuery) {
    return this.customers.list(ctx, q);
  }

  @Perms('customer:export') @Get('export') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="customers.csv"')
  export(@Ctx() ctx: RequestCtx, @Query() q: ListCustomersQuery) {
    return this.customers.exportCsv(ctx, q);
  }

  @Perms('customer:read') @Get(':id')
  get(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.get(ctx, id);
  }

  @Perms('customer:create') @Post()
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreateCustomerDto) {
    return this.customers.create(ctx, dto);
  }

  @Perms('customer:update') @Patch(':id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCustomerDto) {
    return this.customers.update(ctx, id, dto);
  }

  @Perms('customer:delete') @Delete(':id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.remove(ctx, id);
  }

  @Perms('customer:update') @Post(':id/contacts')
  addContact(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ContactDto) {
    return this.customers.addContact(ctx, id, dto);
  }

  @Perms('customer:update') @Patch(':id/contacts/:contactId')
  updateContact(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string, @Body() dto: ContactDto) {
    return this.customers.updateContact(ctx, id, contactId, dto);
  }

  @Perms('customer:update') @Delete(':id/contacts/:contactId') @HttpCode(204)
  removeContact(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return this.customers.removeContact(ctx, id, contactId);
  }
}
