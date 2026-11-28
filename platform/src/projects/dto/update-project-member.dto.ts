import { IsIn } from 'class-validator';
import type { ProjectMemberRole } from '../project-member.entity';

export class UpdateProjectMemberDto {
  @IsIn(['admin', 'member'])
  role!: Exclude<ProjectMemberRole, 'owner'>;
}
