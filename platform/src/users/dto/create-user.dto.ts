import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { UserRole } from '../user.entity';

const normalize = ({ value }: { value: unknown }): unknown => typeof value === 'string' ? value.trim() : value;

export class CreateUserDto {
  @Transform(normalize)
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._-]+$/, { message: 'username 只能包含字母、数字、点、下划线和短横线' })
  username!: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @Length(3, 160)
  email!: string;

  @Transform(normalize)
  @IsOptional()
  @IsString()
  @Length(1, 100)
  displayName?: string;

  @IsString()
  @Length(8, 72)
  password!: string;

  @IsOptional()
  @IsIn(['admin', 'member'])
  role?: UserRole;
}
