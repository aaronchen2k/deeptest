import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import type { ProjectMemberRole } from '../project-member.entity';

export class AddProjectMemberDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  userId!: number;

  @IsOptional()
  @IsIn(['admin', 'member'])
  role?: Exclude<ProjectMemberRole, 'owner'>;
}
