import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const STATE = /^\d{2}$/;

export class CreateCompanyDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsString() @Matches(SLUG, { message: 'slug must be lowercase letters, numbers and hyphens' }) @MaxLength(60) slug: string;
  @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @Matches(STATE, { message: 'stateCode must be a two-digit GST state code' }) stateCode?: string;
  @IsOptional() @Matches(COLOR) brandColor?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class UpdateBrandingDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @Matches(STATE, { message: 'stateCode must be a two-digit GST state code' }) stateCode?: string;
  @IsOptional() @Matches(COLOR) brandColor?: string;
  @IsOptional() @IsString() @MaxLength(500) logoUrl?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class UpdateCompanyDto extends UpdateBrandingDto {
  @IsOptional() @IsEnum(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
}
