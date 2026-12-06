import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

const TYPES = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'TASK'] as const;

export class CreateActivityDto {
  @IsEnum(TYPES) type: (typeof TYPES)[number];
  @IsString() @MinLength(1) @MaxLength(200) subject: string;
  @IsOptional() @IsString() @MaxLength(5000) body?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() dealId?: string;
  @IsOptional() @IsDateString() dueAt?: string;
}

export class UpdateActivityDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(5000) body?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsBoolean() completed?: boolean;
}

export class ListActivitiesQuery {
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() dealId?: string;
  // Open follow-ups (due date set, not completed), earliest first.
  @IsOptional() @IsEnum(['true', 'false']) pending?: 'true' | 'false';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
