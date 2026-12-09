import { rm } from 'node:fs/promises'
import { spawnExecChild, type ExecChild } from '../common/exec-child.js'
import getPort from 'get-port'
import { temporaryDirectory } from 'tempy'
import waitPort from 'wait-port'
import type { SandboxResource, SandboxResourceStartResult } from './types.js'

export type RedisResourceOptions = {
  name?: string
  /** redis-server 可执行文件，默认走 PATH */
  binary?: string
  /** 注入子进程的环境变量名，默认 REDIS_URL */
  envKey?: string
  readyTimeoutMs?: number
}

/** 每个沙箱拉起一个独立的 redis-server，子进程通过 REDIS_URL 使用 */
export class RedisResource implements SandboxResource {
  readonly name: string
  private child: ExecChild | null = null
  private dir: string | null = null

  constructor(private options: RedisResourceOptions = {}) {
    this.name = options.name ?? 'redis'
  }

  async start(): Promise<SandboxResourceStartResult> {
    const port = await getPort({ host: '127.0.0.1' })
    const dir = temporaryDirectory({ prefix: 'sandbox-redis-' })
    this.dir = dir

    let child: ExecChild
    try {
      child = spawnExecChild(
        this.options.binary ?? 'redis-server',
        [
          '--port',
          String(port),
          '--save',
          '',
          '--appendonly',
          'no',
          '--dir',
          dir,
        ],
        {
          stdio: 'ignore',
          reject: false,
          forceKillAfterDelay: 1000,
        },
      )
    } catch (error) {
      // execa 同步抛错（例如参数非法）时也要把临时目录清掉
      await this.stop()
      throw error
    }
    this.child = child

    try {
      const ready = await Promise.race([
        waitPort({
          host: '127.0.0.1',
          port,
          interval: 50,
          timeout: this.options.readyTimeoutMs ?? 3000,
          output: 'silent',
        }),
        child.waitForExit().then(() => {
          const raw = child.nodeChildProcess
          throw new Error(
            `redis-server 在就绪前退出 (code=${raw?.exitCode}, signal=${raw?.signalCode})`,
          )
        }),
      ])

      if (!ready.open) {
        throw new Error(`等待 redis 端口 ${port} 就绪超时`)
      }
    } catch (error) {
      await this.stop()
      throw error
    }

    return {
      env: {
        [this.options.envKey ?? 'REDIS_URL']: `redis://127.0.0.1:${port}`,
      },
    }
  }

  async stop(): Promise<void> {
    const child = this.child
    this.child = null

    try {
      if (child) {
        const raw = child.nodeChildProcess
        if (raw && raw.exitCode === null && raw.signalCode === null) {
          child.kill('SIGTERM')
          await child.waitForExit()
        }
      }
    } finally {
      if (this.dir) {
        await rm(this.dir, { recursive: true, force: true })
        this.dir = null
      }
    }
  }
}
