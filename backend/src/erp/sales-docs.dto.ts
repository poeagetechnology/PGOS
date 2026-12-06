import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MONEY_RE, PCT_RE, QTY_RE } from './money';

export class LineDto {
  @IsOptional() @IsUUID() productId?: string;
  @IsString() @MinLength(1) @MaxLength(300) description: string;
  @IsOptional() @IsString() @MaxLength(20) hsnCode?: string;
  @Matches(QTY_RE, { message: 'quantity must be a positive decimal with up to 3 decimals' }) quantity: string;
  @Matches(MONEY_RE, { message: 'unitPrice must be a decimal amount with up to 2 decimals' }) unitPrice: string;
  @IsOptional() @Matches(PCT_RE, { message: 'discountPct must be between 0 and 100' }) discountPct?: string;
  @IsOptional() @Matches(PCT_RE, { message: 'taxRate must be between 0 and 100' }) taxRate?: string;
}

const lines = () => [IsArray(), ArrayMinSize(1), ArrayMaxSize(200), ValidateNested({ each: true }), Type(() => LineDto)];
const apply = (decorators: PropertyDecorator[]) => (target: object, key: string) => decorators.forEach((d) => d(target, key));

export class CreateQuotationDto {
  @IsUUID() customerId: string;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @apply(lines()) items: LineDto[];
}

export class UpdateQuotationDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @apply(lines()) items?: LineDto[];
}

export class RejectDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class ListQuotationsQuery {
  @IsOptional() @IsEnum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT', 'ACCEPTED', 'REJECTED', 'CONVERTED']) status?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ConvertDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) dueInDays?: number;
}

export class CreateInvoiceDto {
  @IsUUID() customerId: string;
  @IsOptional() @IsDateString() issueDate?: string;
  @IsDateString() dueDate: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @apply(lines()) items: LineDto[];
}

export class UpdateInvoiceDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsDateString() issueDate?: string;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @apply(lines()) items?: LineDto[];
}

export class ListInvoicesQuery {
  @IsOptional() @IsEnum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID']) status?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsEnum(['true']) overdue?: 'true';
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class RecordPaymentDto {
  @Matches(MONEY_RE, { message: 'amount must be a decimal amount with up to 2 decimals' }) amount: string;
  @IsOptional() @IsEnum(['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER']) method?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CARD' | 'CHEQUE' | 'OTHER';
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsDateString() paidAt?: string;
}
