import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { Repository } from 'typeorm'
import { ExperimentDefinitionEntity } from './experiment-definition.entity.js'
import { ExperimentRunEntity, type ExperimentRunStatus } from './experiment-run.entity.js'

export type CreateExperimentInput = {
  name: string
  description: string
  durationSeconds: number
  speed: number
}

export type RunPatch = {
  status?: ExperimentRunStatus
  progress?: number
  elapsedSeconds?: number
}

/** 实验定义的读写 + 运行记录（只做持久化，不跑沙箱） */
@Injectable()
export class ExperimentService {
  constructor(
    @InjectRepository(ExperimentDefinitionEntity)
    private readonly definitions: Repository<ExperimentDefinitionEntity>,
    @InjectRepository(ExperimentRunEntity)
    private readonly runs: Repository<ExperimentRunEntity>,
  ) {}

  createDefinition(input: CreateExperimentInput): Promise<ExperimentDefinitionEntity> {
    return this.definitions.save(this.definitions.create({ id: randomUUID(), ...input }))
  }

  listDefinitions(): Promise<ExperimentDefinitionEntity[]> {
    return this.definitions.find({ order: { id: 'ASC' } })
  }

  getDefinition(id: string): Promise<ExperimentDefinitionEntity | null> {
    return this.definitions.findOneBy({ id })
  }

  createRun(experimentId: string): Promise<ExperimentRunEntity> {
    return this.runs.save(
      this.runs.create({
        id: randomUUID(),
        experimentId,
        status: 'pending',
        progress: 0,
        elapsedSeconds: 0,
      }),
    )
  }

  updateRun(id: string, patch: RunPatch): Promise<void> {
    return this.runs.update({ id }, patch).then(() => undefined)
  }

  getRun(id: string): Promise<ExperimentRunEntity | null> {
    return this.runs.findOneBy({ id })
  }

  listAllRuns(): Promise<ExperimentRunEntity[]> {
    return this.runs.find({ order: { id: 'ASC' } })
  }

  listRuns(experimentId: string): Promise<ExperimentRunEntity[]> {
    return this.runs.find({ where: { experimentId }, order: { id: 'ASC' } })
  }
}
