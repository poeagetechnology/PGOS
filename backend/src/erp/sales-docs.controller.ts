import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import {
  ConvertDto, CreateInvoiceDto, CreateQuotationDto, ListInvoicesQuery, ListQuotationsQuery, RecordPaymentDto, UpdateInvoiceDto, UpdateQuotationDto,
} from './sales-docs.dto';
import { SalesDocsService } from './sales-docs.service';

@Controller()
export class SalesDocsController {
  constructor(private docs: SalesDocsService) {}

  /* quotations */

  @Perms('quotation:read') @Get('quotations')
  quotations(@Ctx() ctx: RequestCtx, @Query() q: ListQuotationsQuery) {
    return this.docs.listQuotations(ctx, q);
  }

  @Perms('quotation:read') @Get('quotations/:id')
  quotation(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.getQuotation(ctx, id);
  }

  @Perms('quotation:create') @Post('quotations')
  createQuotation(@Ctx() ctx: RequestCtx, @Body() dto: CreateQuotationDto) {
    return this.docs.createQuotation(ctx, dto);
  }

  @Perms('quotation:update') @Patch('quotations/:id')
  updateQuotation(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateQuotationDto) {
    return this.docs.updateQuotation(ctx, id, dto);
  }

  @Perms('quotation:delete') @Delete('quotations/:id') @HttpCode(204)
  deleteQuotation(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.deleteQuotation(ctx, id);
  }

  @Perms('quotation:update') @Post('quotations/:id/submit') @HttpCode(200)
  submit(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.submitQuotation(ctx, id);
  }

  @Perms('quotation:approve') @Post('quotations/:id/approve') @HttpCode(200)
  approve(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.approveQuotation(ctx, id);
  }

  @Perms('quotation:approve') @Post('quotations/:id/reject') @HttpCode(200)
  reject(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.rejectQuotation(ctx, id);
  }

  @Perms('quotation:update') @Post('quotations/:id/send') @HttpCode(200)
  send(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.sendQuotation(ctx, id);
  }

  @Perms('quotation:update') @Post('quotations/:id/accept') @HttpCode(200)
  accept(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.acceptQuotation(ctx, id);
  }

  @Perms('quotation:update', 'invoice:create') @Post('quotations/:id/convert') @HttpCode(200)
  convert(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertDto) {
    return this.docs.convertQuotation(ctx, id, dto);
  }

  /* invoices */

  @Perms('invoice:read') @Get('invoices')
  invoices(@Ctx() ctx: RequestCtx, @Query() q: ListInvoicesQuery) {
    return this.docs.listInvoices(ctx, q);
  }

  @Perms('invoice:export') @Get('invoices/export') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="invoices.csv"')
  exportInvoices(@Ctx() ctx: RequestCtx, @Query() q: ListInvoicesQuery) {
    return this.docs.exportInvoices(ctx, q);
  }

  @Perms('invoice:read') @Get('invoices/:id')
  invoice(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.getInvoice(ctx, id);
  }

  @Perms('invoice:create') @Post('invoices')
  createInvoice(@Ctx() ctx: RequestCtx, @Body() dto: CreateInvoiceDto) {
    return this.docs.createInvoice(ctx, dto);
  }

  @Perms('invoice:update') @Patch('invoices/:id')
  updateInvoice(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInvoiceDto) {
    return this.docs.updateInvoice(ctx, id, dto);
  }

  @Perms('invoice:delete') @Delete('invoices/:id') @HttpCode(204)
  deleteInvoice(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.deleteInvoice(ctx, id);
  }

  @Perms('invoice:update') @Post('invoices/:id/issue') @HttpCode(200)
  issue(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.issueInvoice(ctx, id);
  }

  @Perms('invoice:delete') @Post('invoices/:id/void') @HttpCode(200)
  voidInvoice(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.voidInvoice(ctx, id);
  }

  @Perms('payment:create') @Post('invoices/:id/payments') @HttpCode(201)
  pay(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordPaymentDto) {
    return this.docs.recordPayment(ctx, id, dto);
  }

  @Perms('payment:delete') @Delete('invoices/:id/payments/:paymentId')
  removePayment(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.docs.deletePayment(ctx, id, paymentId);
  }
}
