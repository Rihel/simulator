import { Column, Entity, PrimaryColumn } from 'typeorm'

export const EXPERIMENT_RUN_STATUSES = [
  'pending',
  'running',
  'paused',
  'completed',
  'failed',
] as const
export type ExperimentRunStatus = (typeof EXPERIMENT_RUN_STATUSES)[number]

/** 实验运行记录：状态、进度、实际耗时 */
@Entity('experiment_run')
export class ExperimentRunEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id!: string

  /** 所属实验定义 id */
  @Column({ type: 'varchar', length: 36 })
  experimentId!: string

  /** 运行状态 */
  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: ExperimentRunStatus

  /** 进度，0-100 */
  @Column({ type: 'int', default: 0 })
  progress!: number

  /** 耗时，单位秒 */
  @Column({ type: 'int', default: 0 })
  elapsedSeconds!: number
}
