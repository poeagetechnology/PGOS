import { Type } from 'class-transformer';
import {
  IsBoolean, IsEmail, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';

export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED'] as const;
export type LeadStatusT = (typeof LEAD_STATUSES)[number];

export class CreateLeadDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(160) businessName?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
  @IsOptional() @IsString() @MaxLength(40) source?: string;
  @IsOptional() @IsString() @MaxLength(200) sourceDetail?: string;
  @IsOptional() @IsUUID() assignedToId?: string;
  @IsOptional() @IsBoolean() consentGiven?: boolean;
  @IsOptional() @IsBoolean() allowDuplicate?: boolean;
}

export class UpdateLeadDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(160) businessName?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
  @IsOptional() @IsEnum(LEAD_STATUSES) status?: LeadStatusT;
  @IsOptional() @IsUUID() assignedToId?: string;
  @IsOptional() @IsBoolean() optedOut?: boolean;
}

export class ListLeadsQuery {
  @IsOptional() @IsEnum(LEAD_STATUSES) status?: LeadStatusT;
  @IsOptional() @IsString() @MaxLength(40) source?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsUUID() assignedToId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ImportLeadsDto {
  @IsString() @MinLength(1) @MaxLength(5_000_000) csv: string;
  @IsOptional() @IsString() @MaxLength(40) source?: string;
  @IsOptional() @IsBoolean() consentGiven?: boolean;
}

export class ConvertLeadDto {
  @IsOptional() @IsString() @MaxLength(200) dealTitle?: string;
  @IsOptional() @IsString() @MaxLength(20) dealValue?: string;
}
