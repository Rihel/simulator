import 'reflect-metadata'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DataSource } from 'typeorm'
import { ExperimentDefinitionEntity } from '../src/experiment/experiment-definition.entity.js'
import { ExperimentRunEntity } from '../src/experiment/experiment-run.entity.js'

describe('实验实体持久化', () => {
  let ds: DataSource

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [ExperimentDefinitionEntity, ExperimentRunEntity],
      synchronize: true,
      logging: false,
    })
    await ds.initialize()
  })

  afterAll(async () => {
    await ds.destroy()
  })

  it('保存并读取实验定义', async () => {
    const repo = ds.getRepository(ExperimentDefinitionEntity)
    await repo.save(
      repo.create({
        id: 'exp-1',
        name: '派单实验',
        description: 'desc',
        durationSeconds: 60,
        speed: 4,
      }),
    )

    const found = await repo.findOneBy({ id: 'exp-1' })
    expect(found).toMatchObject({ name: '派单实验', durationSeconds: 60, speed: 4 })
  })

  it('保存并读取实验 run，关联实验 id', async () => {
    const defRepo = ds.getRepository(ExperimentDefinitionEntity)
    await defRepo.save(
      defRepo.create({ id: 'exp-2', name: 'x', description: 'd', durationSeconds: 30, speed: 2 }),
    )

    const runRepo = ds.getRepository(ExperimentRunEntity)
    await runRepo.save(runRepo.create({ id: 'run-1', experimentId: 'exp-2', elapsedSeconds: 5 }))

    const found = await runRepo.findOneBy({ id: 'run-1' })
    expect(found).toMatchObject({
      experimentId: 'exp-2',
      elapsedSeconds: 5,
      status: 'pending',
      progress: 0,
    })
  })
})
