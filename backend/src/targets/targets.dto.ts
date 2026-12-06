import { IsDateString, IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateTargetDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsEnum(['REVENUE', 'DEALS_WON']) metric: 'REVENUE' | 'DEALS_WON';
  @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: 'targetValue must be a decimal amount' }) targetValue: string;
  @IsDateString() periodStart: string;
  @IsDateString() periodEnd: string;
}

export class UpdateTargetDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @Matches(/^\d{1,12}(\.\d{1,2})?$/) targetValue?: string;
  @IsOptional() @IsDateString() periodStart?: string;
  @IsOptional() @IsDateString() periodEnd?: string;
}
