import { IsOptional, IsString, Length } from 'class-validator';

export class ChangePasswordDto {
  @IsOptional()
  @IsString()
  @Length(8, 72)
  currentPassword?: string;

  @IsString()
  @Length(8, 72)
  newPassword!: string;
}
