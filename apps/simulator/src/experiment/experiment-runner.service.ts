import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { fileURLToPath } from 'node:url'
import { Sandbox } from '@repo/sandbox'
import { sleep } from '@repo/shared'
import { ExperimentDefinitionEntity } from './experiment-definition.entity.js'
import { ExperimentRunEntity } from './experiment-run.entity.js'
import { ExperimentService } from './experiment.service.js'

const sourceExtension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
const WORKER_ENTRY = fileURLToPath(new URL(`../worker.${sourceExtension}`, import.meta.url))
const DAYJS_MOCK = fileURLToPath(new URL(`../mocks/dayjs.${sourceExtension}`, import.meta.url))

const START_TIME = Date.parse('2024-01-01T00:00:00.000Z')

/** 实验执行：启动沙箱跑业务系统，异步维护 run 的状态与进度，支持暂停/恢复 */
@Injectable()
export class ExperimentRunnerService {
  private readonly sandboxes = new Map<string, Sandbox>()
  private readonly paused = new Set<string>()

  constructor(@Inject(ExperimentService) private readonly experiments: ExperimentService) {}

  /** 创建一条 run（pending）并异步执行，立即返回 */
  async start(experimentId: string): Promise<ExperimentRunEntity> {
    const definition = await this.experiments.getDefinition(experimentId)
    if (!definition) {
      throw new NotFoundException(`实验 ${experimentId} 不存在`)
    }
    const run = await this.experiments.createRun(experimentId)
    void this.execute(run.id, definition)
    return run
  }

  /** 后台执行：pending → running → completed / failed */
  private async execute(runId: string, definition: ExperimentDefinitionEntity): Promise<void> {
    await this.experiments.updateRun(runId, { status: 'running', progress: 0 })

    const name = definition.name
    const speed = definition.speed > 0 ? definition.speed : 1
    // 时长是虚拟秒，真实跑多久 = 时长 / 倍速
    const realHoldMs = Math.max(200, Math.round((definition.durationSeconds * 1000) / speed))

    const sandbox = new Sandbox({
      name,
      entry: WORKER_ENTRY,
      clock: { speed, startTime: START_TIME },
      modules: { dayjs: DAYJS_MOCK },
    })
    this.sandboxes.set(runId, sandbox)
    sandbox.on('state:change', (state) => console.log(`[${name}] state: ${state}`))

    const startedAt = Date.now()
    try {
      await sandbox.run()

      const stepMs = 200
      let waited = 0
      while (waited < realHoldMs) {
        await sleep(stepMs)
        if (this.paused.has(runId)) {
          continue
        }
        waited += stepMs
        await this.experiments.updateRun(runId, {
          progress: Math.min(100, Math.round((waited / realHoldMs) * 100)),
        })
      }

      await this.experiments.updateRun(runId, {
        status: 'completed',
        progress: 100,
        elapsedSeconds: Math.round((Date.now() - startedAt) / 1000),
      })
    } catch (error) {
      console.error(`run ${runId} 执行失败:`, error)
      await this.experiments.updateRun(runId, { status: 'failed' })
    } finally {
      await sandbox.close()
      this.sandboxes.delete(runId)
      this.paused.delete(runId)
    }
  }

  /** 暂停：冻结沙箱虚拟时钟，状态置 paused */
  async pause(runId: string): Promise<ExperimentRunEntity> {
    const sandbox = this.sandboxes.get(runId)
    if (!sandbox) {
      throw new NotFoundException(`run ${runId} 不在运行中`)
    }
    await sandbox.pause()
    this.paused.add(runId)
    await this.experiments.updateRun(runId, { status: 'paused' })
    const run = await this.experiments.getRun(runId)
    if (!run) {
      throw new NotFoundException(`run ${runId} 不存在`)
    }
    return run
  }

  /** 恢复：虚拟时钟从暂停点继续，状态置 running */
  async resume(runId: string): Promise<ExperimentRunEntity> {
    const sandbox = this.sandboxes.get(runId)
    if (!sandbox) {
      throw new NotFoundException(`run ${runId} 不在运行中`)
    }
    await sandbox.resume()
    this.paused.delete(runId)
    await this.experiments.updateRun(runId, { status: 'running' })
    const run = await this.experiments.getRun(runId)
    if (!run) {
      throw new NotFoundException(`run ${runId} 不存在`)
    }
    return run
  }
}
