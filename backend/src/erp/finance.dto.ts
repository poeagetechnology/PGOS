import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MONEY_RE } from './money';

export class CreateExpenseDto {
  @IsString() @MinLength(2) @MaxLength(80) category: string;
  @IsString() @MinLength(2) @MaxLength(300) description: string;
  @Matches(MONEY_RE, { message: 'amount must be a decimal amount with up to 2 decimals' }) amount: string;
  @IsOptional() @Matches(MONEY_RE) taxAmount?: string;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @MaxLength(160) vendor?: string;
  @IsOptional() @IsEnum(['PAID', 'UNPAID']) status?: 'PAID' | 'UNPAID';
}

export class UpdateExpenseDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) category?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(300) description?: string;
  @IsOptional() @Matches(MONEY_RE) amount?: string;
  @IsOptional() @Matches(MONEY_RE) taxAmount?: string;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @MaxLength(160) vendor?: string;
  @IsOptional() @IsEnum(['PAID', 'UNPAID']) status?: 'PAID' | 'UNPAID';
}

export class ListExpensesQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsString() @MaxLength(80) category?: string;
  @IsOptional() @IsEnum(['PAID', 'UNPAID']) status?: 'PAID' | 'UNPAID';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class SummaryQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
