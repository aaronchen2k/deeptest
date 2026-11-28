import { CreateDateColumn, DeleteDateColumn, UpdateDateColumn } from 'typeorm';

export abstract class AuditedEntity {
  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}

export abstract class SoftDeleteEntity extends AuditedEntity {
  @DeleteDateColumn({ type: 'datetime', nullable: true })
  deletedAt!: Date | null;
}
