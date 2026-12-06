import { IsEmail, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MSG, PASSWORD_RULE } from '../auth/auth.dto';

export class CreateUserDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsEmail() email: string;
  @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password: string;
  @IsString() @MaxLength(50) roleKey: string;
}

export class CreateOrgUserDto extends CreateUserDto {
  // Required for company-level roles; ignored for org-wide roles.
  @IsOptional() @IsUUID() companyId?: string;
}

export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsEnum(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
  @IsOptional() @IsString() @MaxLength(50) roleKey?: string;
}
