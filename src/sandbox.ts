import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dayjs from 'dayjs'
import { spawnExecChild, type ExecChild } from './common/exec-child.js'
import { ResourceTracker } from './common/resource-tracker.js'
import { SandboxProtocol } from './protocol.js'
import type { SandboxResource } from './resources/types.js'
import {
  SandboxStateMachine,
  type SandboxState,
  type SandboxStateListener,
} from './sandbox-state.js'

const modulePath = fileURLToPath(import.meta.url)
const root = path.dirname(modulePath)
/** 当前跑的是 TS 源码（tsx）还是编译后的 JS */
const isTypeScript = modulePath.endsWith('.ts')

export type SandboxOptions = {
  name: string
  clock: {
    // 时间流速
    speed: number
    startTime: number
  }
  /**
   * npm 模块劫持：包名 -> mock 模块路径（相对当前工作目录或绝对路径）。
   * mock 里用 `import original from 'sandbox:original:<包名>'` 拿原模块。
   */
  modules?: Record<string, string>
  /**
   * 补丁模块：worker 启动前执行，用来改第三方库的默认行为。
   * 补丁里直接 import 目标库改原型/方法即可（模块缓存保证 worker 拿到同一实例）。
   */
  patches?: string[]
  /**
   * 沙箱资源：数据库、Redis、队列等。
   * start 返回的 env 会注入子进程，stop 在关闭时按逆序执行。
   */
  resources?: SandboxResource[]
  /** 等待 worker ready 的超时，默认 10000ms */
  readyTimeoutMs?: number
}

export class Sandbox {
  protocol!: SandboxProtocol
  private child: ExecChild | null = null
  private stateMachine = new SandboxStateMachine()
  private resources = new ResourceTracker()
  private ready?: () => void
  private closed = false

  constructor(private options: SandboxOptions) {}

  get state(): SandboxState {
    return this.stateMachine.state
  }

  /** 用方法访问状态，避免 TS 对 getter 做过度收窄 */
  private is(state: SandboxState): boolean {
    return this.stateMachine.state === state
  }

  /** 订阅状态变化，返回取消订阅函数 */
  onChange(listener: SandboxStateListener): () => void {
    return this.stateMachine.onChange(listener)
  }

  /**
   * 启动沙箱：starting → 获取资源 → 拉起 worker → 等 ready → ready。
   * 任一步失败会回滚资源并把状态置为 failed。
   */
  async run(): Promise<void> {
    if (this.state !== 'idle') {
      throw new Error(`Sandbox 只能从 idle 启动，当前状态: ${this.state}`)
    }
    this.stateMachine.transition('starting')
    this.closed = false

    const env = this.createEnv()

    try {
      await this.startResources(env)

      const child = this.spawnChild(env)
      this.child = child
      this.protocol = new SandboxProtocol({
        sendMessage: (message) => child.sendMessage(message),
        getEachMessage: () => child.getEachMessage(),
      })
      const ready = this.createReady(child)
      this.wireProtocol()
      this.watchChild(child)

      await ready

      if (this.is('starting')) {
        this.stateMachine.transition('ready')
      }
    } catch (error) {
      if (this.is('starting')) {
        this.stateMachine.transition('failed')
      }
      try {
        await this.shutdown()
      } catch {
        // 清理异常不能掩盖启动阶段的原始错误
      }
      throw error
    }
  }

  /**
   * 关闭沙箱：stopping → 终止 worker → 释放资源 → stopped。
   * 可重复调用；idle 状态下直接置为 stopped。
   */
  async close(): Promise<void> {
    if (this.is('stopped') || this.is('failed')) {
      return
    }
    if (this.is('idle')) {
      this.stateMachine.transition('stopped')
      return
    }

    this.stateMachine.transition('stopping')
    try {
      await this.shutdown()
    } finally {
      if (this.is('stopping')) {
        this.stateMachine.transition('stopped')
      }
    }
  }

  private createEnv(): NodeJS.ProcessEnv {
    const { speed, startTime } = this.options.clock

    return {
      ...process.env,
      SANDBOX_NAME: this.options.name,
      SANDBOX_CLOCK_SPEED: String(speed),
      SANDBOX_CLOCK_START: String(startTime),
      SANDBOX_MODULES: JSON.stringify(
        Object.fromEntries(
          Object.entries(this.options.modules ?? {}).map(([name, mockFile]) => [
            name,
            path.resolve(mockFile),
          ]),
        ),
      ),
      SANDBOX_PATCHES: JSON.stringify(
        (this.options.patches ?? []).map((patchFile) => path.resolve(patchFile)),
      ),
    }
  }

  private async startResources(env: NodeJS.ProcessEnv): Promise<void> {
    for (const resource of this.options.resources ?? []) {
      if (this.closed) {
        return
      }

      await this.resources.track(async () => {
        const result = await resource.start({ sandboxName: this.options.name })
        if (result?.env) {
          Object.assign(env, result.env)
        }
        return () => resource.stop()
      })
    }
  }

  private spawnChild(env: NodeJS.ProcessEnv): ExecChild {
    const preloadPath = path.join(
      root,
      isTypeScript ? 'preload/index.ts' : 'preload/index.js',
    )
    const workerPath = path.join(root, isTypeScript ? 'worker.ts' : 'worker.js')

    // tsx 模式用 Node 自带的 --import 把 tsx loader 和 preload 一起在入口之前加载
    const args = isTypeScript
      ? ['--import', 'tsx', '--import', preloadPath, workerPath]
      : ['--import', preloadPath, workerPath]

    console.log(
      `sandbox [${this.options.name}] start`,
      dayjs().format('YYYY-MM-DD HH:mm:ss'),
      `speed=${this.options.clock.speed}`,
    )

    return spawnExecChild(process.execPath, args, {
      // stdio 继承保持 worker 日志直通；ipc 让 execa 自动建立消息通道
      stdio: ['inherit', 'inherit', 'inherit'],
      ipc: true,
      cwd: root,
      env,
      // 关闭时先 SIGTERM，超时未退出再 SIGKILL
      forceKillAfterDelay: 1000,
      reject: false,
    })
  }

  /** 等 worker 发来 ready；超时、提前退出或 spawn 失败都会 reject */
  private createReady(child: ExecChild): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const raw = child.nodeChildProcess
      if (!raw) {
        reject(new Error('worker 子进程创建失败'))
        return
      }

      const timeoutMs = this.options.readyTimeoutMs ?? 10_000
      const timer = setTimeout(() => {
        reject(new Error(`等待 worker ready 超时（${timeoutMs}ms）`))
      }, timeoutMs)
      timer.unref()

      const cleanup = () => {
        clearTimeout(timer)
        raw.off('exit', onExit)
        raw.off('error', onError)
      }
      const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
        cleanup()
        reject(new Error(`worker 在 ready 之前退出 (code=${code}, signal=${signal})`))
      }
      const onError = (error: Error) => {
        cleanup()
        reject(error)
      }

      raw.once('exit', onExit)
      raw.once('error', onError)

      this.ready = () => {
        cleanup()
        resolve()
      }
    })
  }

  private wireProtocol(): void {
    // 等子进程注册好监听、发来 ready 再发业务消息，避免消息发在监听注册之前被丢掉
    this.protocol.onMessage('ready', () => {
      this.ready?.()
      void this.protocol.sendMessage('test', {
        message: 'Hello from main process!',
      })
    })
    this.protocol.onMessage('response', (payload) => {
      console.log('收到 worker 回复:', payload.data)
    })
  }

  private watchChild(child: ExecChild): void {
    child.nodeChildProcess?.on('exit', (code, signal) => {
      this.child = null
      console.log(
        `Child process exited with code ${code}${signal ? `, signal ${signal}` : ''}`,
      )

      if (this.is('ready')) {
        this.stateMachine.transition('failed')
        void this.shutdown().catch((error) => {
          console.error(`[${this.options.name}] 资源清理失败:`, error)
        })
      }
    })
  }

  /** 终止子进程并释放资源；可重复调用 */
  private async shutdown(): Promise<void> {
    this.closed = true
    await this.stopChild()
    await this.resources.dispose()
  }

  private async stopChild(): Promise<void> {
    const child = this.child
    this.child = null
    const raw = child?.nodeChildProcess
    if (!child || !raw || raw.exitCode !== null || raw.signalCode !== null) {
      return
    }

    // 先断开 IPC 再终止，避免子进程在关闭过程中还收到新消息
    if (raw.connected) {
      raw.disconnect()
    }

    // execa 的 forceKillAfterDelay 会在 SIGTERM 后 1s 补 SIGKILL；
    // waitForExit 会等到子进程真正退出，而不是像旧实现那样只等一个定时器。
    child.kill('SIGTERM')
    await child.waitForExit()
  }
}
