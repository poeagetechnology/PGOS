import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreatePipelineDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
}

export class UpdatePipelineDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class CreateStageDto {
  @IsString() @MinLength(1) @MaxLength(60) name: string;
  @IsOptional() @IsEnum(['OPEN', 'WON', 'LOST']) kind?: 'OPEN' | 'WON' | 'LOST';
  @IsOptional() @IsInt() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsInt() @Min(0) position?: number;
}

export class UpdateStageDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;
  @IsOptional() @IsEnum(['OPEN', 'WON', 'LOST']) kind?: 'OPEN' | 'WON' | 'LOST';
  @IsOptional() @IsInt() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsInt() @Min(0) position?: number;
}
