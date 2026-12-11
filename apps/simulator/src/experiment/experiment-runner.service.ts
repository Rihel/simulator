import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { fileURLToPath } from 'node:url'
import { Sandbox } from '@repo/sandbox'
import { sleep } from '@repo/shared'
import { ExperimentRunEntity } from './experiment-run.entity.js'
import { ExperimentService } from './experiment.service.js'

const sourceExtension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
const WORKER_ENTRY = fileURLToPath(new URL(`../worker.${sourceExtension}`, import.meta.url))
const DAYJS_MOCK = fileURLToPath(new URL(`../mocks/dayjs.${sourceExtension}`, import.meta.url))

const START_TIME = Date.parse('2024-01-01T00:00:00.000Z')
const HOLD_MS = 1500
const SPEED = 4

/** 实验执行：启动沙箱跑业务系统，异步维护 run 的状态与进度 */
@Injectable()
export class ExperimentRunnerService {
  constructor(@Inject(ExperimentService) private readonly experiments: ExperimentService) {}

  /** 创建一条 run（pending）并异步执行，立即返回 */
  async start(experimentId: string): Promise<ExperimentRunEntity> {
    const definition = await this.experiments.getDefinition(experimentId)
    if (!definition) {
      throw new NotFoundException(`实验 ${experimentId} 不存在`)
    }
    const run = await this.experiments.createRun(experimentId)
    void this.execute(run.id, definition.name)
    return run
  }

  /** 后台执行：pending → running → completed / failed */
  private async execute(runId: string, name: string): Promise<void> {
    await this.experiments.updateRun(runId, { status: 'running', progress: 0 })

    try {
      const elapsedSeconds = await this.runSandbox(name, (progress) =>
        this.experiments.updateRun(runId, { progress }),
      )
      await this.experiments.updateRun(runId, {
        status: 'completed',
        progress: 100,
        elapsedSeconds,
      })
    } catch (error) {
      console.error(`run ${runId} 执行失败:`, error)
      await this.experiments.updateRun(runId, { status: 'failed' })
    }
  }

  /** 启动沙箱跑业务系统；holdMs 期间按进度回调；返回真实耗时（秒，取整） */
  private async runSandbox(
    name: string,
    onProgress: (progress: number) => Promise<void>,
  ): Promise<number> {
    const sandbox = new Sandbox({
      name,
      entry: WORKER_ENTRY,
      clock: { speed: SPEED, startTime: START_TIME },
      modules: { dayjs: DAYJS_MOCK },
    })
    sandbox.onChange((state) => console.log(`[${name}] state: ${state}`))

    const startedAt = performance.now()
    try {
      await sandbox.run()

      const stepMs = 200
      let waited = 0
      while (waited < HOLD_MS) {
        await sleep(Math.min(stepMs, HOLD_MS - waited))
        waited += stepMs
        await onProgress(Math.min(100, Math.round((waited / HOLD_MS) * 100)))
      }
    } finally {
      await sandbox.close()
    }

    return Math.round((performance.now() - startedAt) / 1000)
  }
}
