import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const NOTE_COLORS = ['yellow', 'blue', 'green', 'pink', 'purple', 'white'] as const;

export class CreateNoteDto {
  @IsString() @MinLength(1) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(20_000) body?: string;
  @IsOptional() @IsIn(NOTE_COLORS) color?: (typeof NOTE_COLORS)[number];
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() shared?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
}

export class UpdateNoteDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(20_000) body?: string;
  @IsOptional() @IsIn(NOTE_COLORS) color?: (typeof NOTE_COLORS)[number];
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() shared?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
}

export class ListNotesQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['mine', 'shared']) scope?: 'mine' | 'shared';
}
