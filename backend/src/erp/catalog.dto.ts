import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MONEY_RE, PCT_RE, QTY_RE } from './money';

export class CreateProductDto {
  @IsString() @MinLength(1) @MaxLength(40) sku: string;
  @IsString() @MinLength(2) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsEnum(['PRODUCT', 'SERVICE']) type?: 'PRODUCT' | 'SERVICE';
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsOptional() @Matches(MONEY_RE) price?: string;
  @IsOptional() @Matches(MONEY_RE) costPrice?: string;
  @IsOptional() @Matches(PCT_RE, { message: 'taxRate must be a percentage between 0 and 100' }) taxRate?: string;
  @IsOptional() @IsString() @MaxLength(20) hsnCode?: string;
  @IsOptional() @IsBoolean() trackStock?: boolean;
  @IsOptional() @Matches(QTY_RE) reorderLevel?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @Matches(QTY_RE) openingStock?: string;
}

export class UpdateProductDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(40) sku?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsOptional() @Matches(MONEY_RE) price?: string;
  @IsOptional() @Matches(MONEY_RE) costPrice?: string;
  @IsOptional() @Matches(PCT_RE) taxRate?: string;
  @IsOptional() @IsString() @MaxLength(20) hsnCode?: string;
  @IsOptional() @IsBoolean() trackStock?: boolean;
  @IsOptional() @Matches(QTY_RE) reorderLevel?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class ListProductsQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsEnum(['PRODUCT', 'SERVICE']) type?: 'PRODUCT' | 'SERVICE';
  @IsOptional() @IsEnum(['true', 'false']) active?: 'true' | 'false';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class CategoryDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
}

export class CreateSupplierDto {
  @IsString() @MinLength(2) @MaxLength(160) name: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
}

export class UpdateSupplierDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
}
