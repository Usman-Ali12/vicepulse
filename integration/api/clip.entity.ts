// TEMPLATE: copy to apps/api/src/clips/ and add ClipEntity to your TypeORM entities / migration.
// Written for TypeORM + PostgreSQL. Not compiled against your repo, adjust names to match yours.
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type ClipStatus = 'candidate' | 'rendered' | 'approved' | 'rejected' | 'failed';

@Entity('clips')
export class ClipEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Id of your recording / media record in the database. */
  @Index()
  @Column()
  recordingId!: string;

  @Column('int')
  rank!: number;

  @Column('float')
  startSec!: number;

  @Column('float')
  endSec!: number;

  @Column('float')
  score!: number;

  /** The signals that made this a highlight, shown in the dashboard so you can see why it was picked. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  signals!: Array<{ kind: string; timeSec: number; strength: number }>;

  @Column({ type: 'varchar', default: 'candidate' })
  status!: ClipStatus;

  @Column({ type: 'varchar', nullable: true })
  filePath!: string | null;

  @Column({ type: 'varchar', nullable: true })
  thumbnailPath!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
