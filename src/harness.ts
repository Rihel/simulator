import dayjs from 'dayjs'
import { getEachMessage, sendMessage } from 'execa'
import { createApp } from './app/main.js'
import { SandboxProtocol } from './protocol.js'

export type HarnessOptions = {
  name: string
  databaseFile?: string
  redisUrl?: string
}

/** 从环境变量读取主线程注入的配置；只有 harness 碰环境变量 */
function readHarnessOptions(): HarnessOptions {
  const databaseFile = process.env.DATABASE_URL?.replace(/^file:/, '')
  const redisUrl = process.env.REDIS_URL

  return {
    name: process.env.SANDBOX_NAME ?? 'worker',
    ...(databaseFile ? { databaseFile } : {}),
    ...(redisUrl ? { redisUrl } : {}),
  }
}

/** 负责 worker 与主线程的全部交互：启动 app、ready、业务消息、退出信号 */
export async function runHarness(options: HarnessOptions = readHarnessOptions()) {
  console.log(
    `[${options.name}] worker start`,
    dayjs().format('YYYY-MM-DD HH:mm:ss.SSS'),
  )

  const app = await createApp(options)

  const protocol = new SandboxProtocol({
    sendMessage: (message) => sendMessage(message),
    getEachMessage: () => getEachMessage(),
  })
  protocol.onMessage('test', async (payload) => {
    console.log(`[${options.name}] Received test message:`, payload.data)
    await protocol.sendMessage('response', {
      from: options.name,
      message: 'Hello from worker!',
    })
  })

  // 监听注册完再握手，父进程收到 ready 后才发业务消息
  void protocol.sendMessage('ready', { pid: process.pid, name: options.name })

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true

    try {
      await app.close()
    } catch (error) {
      console.error(`[${options.name}] NestJS 关闭失败:`, error)
    }
    process.exit(0)
  }

  process.once('SIGTERM', () => void shutdown())
  process.once('SIGINT', () => void shutdown())
}
