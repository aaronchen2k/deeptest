import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { SoftDeleteEntity } from '../common/audited.entity';
import { User } from '../users/user.entity';
import type { ProjectMember } from './project-member.entity';

export type ProjectStatus = 'active' | 'archived';

@Entity('projects')
@Index('UQ_projects_code', ['code'], { unique: true })
export class Project extends SoftDeleteEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  code!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: ProjectStatus;

  @Column()
  ownerId!: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ownerId' })
  owner!: User;

  @OneToMany('ProjectMember', 'project')
  members!: ProjectMember[];
}
