import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const MONEY_MSG = 'must be a decimal amount with up to 2 decimals';

export class CreateDealDto {
  @IsString() @MinLength(2) @MaxLength(200) title: string;
  @IsOptional() @Matches(MONEY, { message: `value ${MONEY_MSG}` }) value?: string;
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() stageId?: string;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class UpdateDealDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) title?: string;
  @IsOptional() @Matches(MONEY, { message: `value ${MONEY_MSG}` }) value?: string;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
}

export class MoveDealDto {
  @IsUUID() stageId: string;
  @IsOptional() @IsString() @MaxLength(300) lostReason?: string;
}

export class ListDealsQuery {
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() stageId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsEnum(['open', 'won', 'lost']) state?: 'open' | 'won' | 'lost';
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}
