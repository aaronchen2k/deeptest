import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { AuditedEntity } from '../common/audited.entity';
import { User } from '../users/user.entity';
import { Project } from './project.entity';

export type ProjectMemberRole = 'owner' | 'admin' | 'member';

@Entity('project_members')
@Unique('UQ_project_members_project_user', ['projectId', 'userId'])
export class ProjectMember extends AuditedEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  projectId!: number;

  @Column()
  userId!: number;

  @Column({ type: 'varchar', length: 20, default: 'member' })
  role!: ProjectMemberRole;

  @ManyToOne(() => Project, (project) => project.members, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project!: Project;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;
}
