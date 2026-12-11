import dayjs from 'dayjs'
import { getEachMessage, sendMessage } from 'execa'
import { getClock } from './preload/clock.js'
import { getScheduler } from './preload/scheduler.js'
import { SandboxProtocol } from './protocol.js'

/** worker 里被仿真的应用：关闭沙箱时调用 close() */
export type WorkerApp = {
  close(): Promise<unknown> | unknown
}

export type WorkerContext = {
  /** 对应 Sandbox.name */
  name: string
  /** 沙箱注入的环境变量（资源 start() 返回的 env 已合并进来） */
  env: NodeJS.ProcessEnv
}

export type WorkerStart = (context: WorkerContext) => WorkerApp | Promise<WorkerApp>

/**
 * worker 侧的通用引导：启动应用、握手 ready、响应控制消息、退出时关闭应用。
 * 应用入口只需要提供 start 工厂，不需要自己处理 IPC 和信号。
 */
export async function runWorker(start: WorkerStart): Promise<void> {
  const name = process.env.SANDBOX_NAME ?? 'worker'
  console.log(`[${name}] worker start`, dayjs().format('YYYY-MM-DD HH:mm:ss.SSS'))

  const app = await start({ name, env: process.env })

  const protocol = new SandboxProtocol({
    sendMessage: (message) => sendMessage(message),
    getEachMessage: () => getEachMessage(),
  })
  protocol.onMessage('test', async (payload) => {
    console.log(`[${name}] Received test message:`, payload.data)
    await protocol.sendMessage('response', {
      from: name,
      message: 'Hello from worker!',
    })
  })

  protocol.onMessage('pause', async () => {
    getClock()?.pause()
    getScheduler()?.pause()
    await protocol.sendMessage('paused', {})
  })

  protocol.onMessage('resume', async () => {
    getClock()?.resume()
    getScheduler()?.resume()
    await protocol.sendMessage('resumed', {})
  })

  // 监听注册完再握手，父进程收到 ready 后才发业务消息
  void protocol.sendMessage('ready', { pid: process.pid, name })

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true

    try {
      await app.close()
    } catch (error) {
      console.error(`[${name}] 应用关闭失败:`, error)
    }
    process.exit(0)
  }

  process.once('SIGTERM', () => void shutdown())
  process.once('SIGINT', () => void shutdown())
}
