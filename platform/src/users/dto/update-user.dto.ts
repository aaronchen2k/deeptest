import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { UserRole, UserStatus } from '../user.entity';

const normalize = ({ value }: { value: unknown }): unknown => typeof value === 'string' ? value.trim() : value;

export class UpdateUserDto {
  @Transform(normalize)
  @IsOptional()
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._-]+$/, { message: 'username 只能包含字母、数字、点、下划线和短横线' })
  username?: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsOptional()
  @IsEmail()
  @Length(3, 160)
  email?: string;

  @Transform(normalize)
  @IsOptional()
  @IsString()
  @Length(1, 100)
  displayName?: string;

  @IsOptional()
  @IsIn(['admin', 'member'])
  role?: UserRole;

  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: UserStatus;
}
