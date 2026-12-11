import { Column, Entity, PrimaryColumn } from 'typeorm'

/** 实验定义：一次实验的静态配置（跑什么、跑多久） */
@Entity('experiment_definition')
export class ExperimentDefinitionEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id!: string

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'text' })
  description!: string

  /** 时长，单位秒 */
  @Column({ type: 'int' })
  durationSeconds!: number

  /** 倍速，正整数；定义后不可改 */
  @Column({ type: 'int', default: 1 })
  speed!: number
}
