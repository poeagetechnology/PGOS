import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MONEY_RE, QTY_RE } from './money';

export class AdjustStockDto {
  @IsUUID() productId: string;
  @Matches(/^-?\d{1,11}(\.\d{1,3})?$/, { message: 'quantity must be a signed decimal, e.g. 5 or -2.5' }) quantity: string;
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}

export class ListMovementsQuery {
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class PurchaseItemDto {
  @IsUUID() productId: string;
  @Matches(QTY_RE) quantity: string;
  @Matches(MONEY_RE) unitCost: string;
}

export class CreatePurchaseOrderDto {
  @IsUUID() supplierId: string;
  @IsOptional() @IsDateString() expectedDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PurchaseItemDto) items: PurchaseItemDto[];
}

export class UpdatePurchaseOrderDto {
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsDateString() expectedDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PurchaseItemDto) items?: PurchaseItemDto[];
}

export class ListPurchaseOrdersQuery {
  @IsOptional() @IsEnum(['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED']) status?: 'DRAFT' | 'ORDERED' | 'RECEIVED' | 'CANCELLED';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}
