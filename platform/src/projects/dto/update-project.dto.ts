import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import type { ProjectStatus } from '../project.entity';

const normalizeText = ({ value }: { value: unknown }): unknown => typeof value === 'string' ? value.trim() : value;
const normalizeCode = ({ value }: { value: unknown }): unknown => typeof value === 'string' ? value.trim().toLowerCase() : value;

export class UpdateProjectDto {
  @Transform(normalizeCode)
  @IsOptional()
  @IsString()
  @Length(2, 50)
  @Matches(/^[a-z0-9][a-z0-9_-]*$/, { message: 'code 只能包含小写字母、数字、下划线和短横线，且必须以字母或数字开头' })
  code?: string;

  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(['active', 'archived'])
  status?: ProjectStatus;
}
