import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { SoftDeleteEntity } from '../common/audited.entity';
import type { Project } from '../projects/project.entity';

export type UserRole = 'admin' | 'member';
export type UserStatus = 'active' | 'disabled';

@Entity('users')
@Index('UQ_users_username', ['username'], { unique: true })
@Index('UQ_users_email', ['email'], { unique: true })
export class User extends SoftDeleteEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  username!: string;

  @Column({ type: 'varchar', length: 160 })
  email!: string;

  @Column({ type: 'varchar', length: 100 })
  displayName!: string;

  @Column({ type: 'varchar', length: 100, select: false })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 20, default: 'member' })
  role!: UserRole;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: UserStatus;

  @Column({ type: 'datetime', nullable: true })
  lastLoginAt!: Date | null;

  @OneToMany('Project', 'owner')
  ownedProjects!: Project[];
}
