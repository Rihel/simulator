import { rm } from 'node:fs/promises'
import { spawnExecChild, type ExecChild } from '../common/exec-child.js'
import getPort from 'get-port'
import { temporaryDirectory } from 'tempy'
import waitPort from 'wait-port'
import type {
  SandboxResource,
  SandboxResourceContext,
  SandboxResourceStartResult,
} from './types.js'

export type RedisResourceOptions = {
  name?: string
  /** redis-server 可执行文件，默认走 PATH */
  binary?: string
  /**
   * 复用已有 redis（比如多个沙箱共享一个进程）时不启动新的 redis-server，
   * stop 也不会关闭它。连接信息仍通过 env 注入子进程。
   */
  url?: string
  /** 注入子进程的环境变量名，默认 REDIS_URL */
  envKey?: string
  /**
   * 注入子进程的 key 前缀（REDIS_KEY_PREFIX），默认用沙箱名。
   * preload 里的 @redis/client mock 会在 createClient 时把它加到 keyPrefix 上，
   * 应用代码完全不需要感知。
   */
  keyPrefix?: string
  readyTimeoutMs?: number
}

/** 默认每个沙箱拉起独立的 redis-server；传 url 时复用已有实例，只注入命名空间 */
export class RedisResource implements SandboxResource {
  readonly name: string
  private child: ExecChild | null = null
  private dir: string | null = null
  private currentUrl: string | null = null

  constructor(private options: RedisResourceOptions = {}) {
    this.name = options.name ?? 'redis'
  }

  /** 启动后的连接地址；未启动或已停止时为 undefined */
  get url(): string | undefined {
    return this.currentUrl ?? undefined
  }

  async start(
    context: SandboxResourceContext,
  ): Promise<SandboxResourceStartResult> {
    const keyPrefix = this.options.keyPrefix ?? `${context.sandboxName}:`

    // 共享模式：只把已有连接和本沙箱的命名空间交给子进程
    if (this.options.url) {
      this.currentUrl = this.options.url
      return {
        env: {
          [this.options.envKey ?? 'REDIS_URL']: this.options.url,
          REDIS_KEY_PREFIX: keyPrefix,
        },
      }
    }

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

    const url = `redis://127.0.0.1:${port}`
    this.currentUrl = url

    return {
      env: {
        [this.options.envKey ?? 'REDIS_URL']: url,
        REDIS_KEY_PREFIX: keyPrefix,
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
      this.currentUrl = null
      if (this.dir) {
        await rm(this.dir, { recursive: true, force: true })
        this.dir = null
      }
    }
  }
}
