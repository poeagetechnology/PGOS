import { IsEnum, IsOptional, IsString, MaxLength, MinLength, IsBoolean, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateIntegrationDto {
  @IsEnum(['JUSTDIAL', 'INDIAMART', 'WEBHOOK']) provider: 'JUSTDIAL' | 'INDIAMART' | 'WEBHOOK';
  @IsString() @MinLength(2) @MaxLength(80) name: string;
}

export class UpdateIntegrationDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

export class EventsQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
