import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Ctx, Perms, RequestCtx } from '../common/decorators';
import { CategoryDto, CreateProductDto, CreateSupplierDto, ListProductsQuery, UpdateProductDto, UpdateSupplierDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

@Controller()
export class CatalogController {
  constructor(private catalog: CatalogService) {}

  @Perms('product:read') @Get('products')
  products(@Ctx() ctx: RequestCtx, @Query() q: ListProductsQuery) {
    return this.catalog.listProducts(ctx, q);
  }

  @Perms('product:read') @Get('products/:id')
  product(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getProduct(ctx, id);
  }

  @Perms('product:create') @Post('products')
  createProduct(@Ctx() ctx: RequestCtx, @Body() dto: CreateProductDto) {
    return this.catalog.createProduct(ctx, dto);
  }

  @Perms('product:update') @Patch('products/:id')
  updateProduct(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto) {
    return this.catalog.updateProduct(ctx, id, dto);
  }

  @Perms('product:delete') @Delete('products/:id') @HttpCode(204)
  removeProduct(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.removeProduct(ctx, id);
  }

  @Perms('product:read') @Get('product-categories')
  categories(@Ctx() ctx: RequestCtx) {
    return this.catalog.listCategories(ctx);
  }

  @Perms('product:create') @Post('product-categories')
  createCategory(@Ctx() ctx: RequestCtx, @Body() dto: CategoryDto) {
    return this.catalog.createCategory(ctx, dto);
  }

  @Perms('product:delete') @Delete('product-categories/:id') @HttpCode(204)
  removeCategory(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.removeCategory(ctx, id);
  }

  @Perms('supplier:read') @Get('suppliers')
  suppliers(@Ctx() ctx: RequestCtx, @Query('q') q?: string) {
    return this.catalog.listSuppliers(ctx, q);
  }

  @Perms('supplier:read') @Get('suppliers/:id')
  supplier(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getSupplier(ctx, id);
  }

  @Perms('supplier:create') @Post('suppliers')
  createSupplier(@Ctx() ctx: RequestCtx, @Body() dto: CreateSupplierDto) {
    return this.catalog.createSupplier(ctx, dto);
  }

  @Perms('supplier:update') @Patch('suppliers/:id')
  updateSupplier(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto) {
    return this.catalog.updateSupplier(ctx, id, dto);
  }

  @Perms('supplier:delete') @Delete('suppliers/:id') @HttpCode(204)
  removeSupplier(@Ctx() ctx: RequestCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.removeSupplier(ctx, id);
  }
}
