import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export const CARD_COLORS = ['white', 'yellow', 'blue', 'green', 'pink', 'purple'] as const;

export class CreateBoardDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  // Column names for the new, empty board. Defaults to an ideas pipeline.
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MinLength(1, { each: true }) @MaxLength(60, { each: true }) columns?: string[];
}

export class UpdateBoardDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}

export class ColumnDto {
  @IsString() @MinLength(1) @MaxLength(60) name: string;
}

export class UpdateColumnDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(50) position?: number;
}

export class CreateCardDto {
  @IsUUID() columnId: string;
  @IsString() @MinLength(1) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsIn(CARD_COLORS) color?: (typeof CARD_COLORS)[number];
}

export class UpdateCardDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsIn(CARD_COLORS) color?: (typeof CARD_COLORS)[number];
}

export class MoveCardDto {
  @IsUUID() columnId: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000) position?: number;
}
