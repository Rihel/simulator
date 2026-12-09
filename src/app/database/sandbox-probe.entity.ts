import { Column, Entity, PrimaryColumn } from 'typeorm'

/** sandbox_probe 由 SqliteResource 建表并写入种子数据，worker 只读 */
@Entity('sandbox_probe')
export class SandboxProbe {
  @PrimaryColumn('text')
  key!: string

  @Column('text')
  value!: string
}
