import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { AdjustStockDto, CreatePurchaseOrderDto, ListMovementsQuery, ListPurchaseOrdersQuery, UpdatePurchaseOrderDto } from './inventory.dto';
import { InventoryService } from './inventory.service';

@Controller()
export class InventoryController {
  constructor(private inventory: InventoryService) {}

  @Perms('inventory:read') @Get('inventory/summary')
  summary(@Ctx() ctx: RequestCtx) {
    return this.inventory.summary(ctx);
  }

  @Perms('inventory:read') @Get('inventory/movements')
  movements(@Ctx() ctx: RequestCtx, @Query() q: ListMovementsQuery) {
    return this.inventory.movements(ctx, q);
  }

  @Perms('inventory:create') @Post('inventory/adjust')
  adjust(@Ctx() ctx: RequestCtx, @Body() dto: AdjustStockDto) {
    return this.inventory.adjust(ctx, dto);
  }

  @Perms('purchase:read') @Get('purchase-orders')
  list(@Ctx() ctx: RequestCtx, @Query() q: ListPurchaseOrdersQuery) {
    return this.inventory.listPurchaseOrders(ctx, q);
  }

  @Perms('purchase:read') @Get('purchase-orders/:id')
  get(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.getPurchaseOrder(ctx, id);
  }

  @Perms('purchase:create') @Post('purchase-orders')
  create(@Ctx() ctx: RequestCtx, @Body() dto: CreatePurchaseOrderDto) {
    return this.inventory.createPurchaseOrder(ctx, dto);
  }

  @Perms('purchase:update') @Patch('purchase-orders/:id')
  update(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePurchaseOrderDto) {
    return this.inventory.updatePurchaseOrder(ctx, id, dto);
  }

  @Perms('purchase:delete') @Delete('purchase-orders/:id') @HttpCode(204)
  remove(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.deletePurchaseOrder(ctx, id);
  }

  @Perms('purchase:approve') @Post('purchase-orders/:id/order') @HttpCode(200)
  order(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.order(ctx, id);
  }

  @Perms('purchase:update') @Post('purchase-orders/:id/receive') @HttpCode(200)
  receive(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.receive(ctx, id);
  }

  @Perms('purchase:update') @Post('purchase-orders/:id/cancel') @HttpCode(200)
  cancel(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.cancel(ctx, id);
  }
}
