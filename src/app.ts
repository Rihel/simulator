import { execaSync } from 'execa'
import { RedisResource } from './resources/redis-resource.js'
import { SqliteResource } from './resources/sqlite-resource.js'
import type { SandboxResource } from './resources/types.js'
import { Sandbox } from './sandbox.js'

const PROBE_SQL = [
  'CREATE TABLE IF NOT EXISTS sandbox_probe (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  "INSERT INTO sandbox_probe (key, value) VALUES ('message', 'hello from sqlite resource')",
]

function hasRedis(): boolean {
  try {
    return (
      execaSync('redis-server', ['--version'], {
        stdio: 'ignore',
        reject: false,
      }).exitCode === 0
    )
  } catch {
    return false
  }
}

/** 每个沙箱一套独立资源：各自的 sqlite 文件、各自的 redis 进程 */
function createResources(): SandboxResource[] {
  const resources: SandboxResource[] = [
    new SqliteResource({ setup: PROBE_SQL }),
  ]
  if (hasRedis()) {
    resources.push(new RedisResource())
  }
  return resources
}

async function main() {
  const startTime = Date.now()
  const sandboxes = [
    { name: 'A', speed: 1 },
    { name: 'B', speed: 3 },
  ].map(({ name, speed }) => {
    const sandbox = new Sandbox({
      name,
      clock: { speed, startTime },
      resources: createResources(),
    })
    sandbox.onChange((state) => {
      console.log(`[${name}] state: ${state}`)
    })
    return sandbox
  })

  let closing = false
  const shutdown = async (signal: NodeJS.Signals) => {
    if (closing) return
    closing = true
    console.log(`\n收到 ${signal}，关闭所有沙箱...`)
    try {
      await Promise.all(sandboxes.map((sandbox) => sandbox.close()))
    } catch (error) {
      console.error('关闭沙箱失败:', error)
    }
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))

  console.log(
    `沙箱 A = 1x，沙箱 B = 3x，共用虚拟起点 ${new Date(startTime).toISOString()}`,
  )

  const results = await Promise.allSettled(
    sandboxes.map((sandbox) => sandbox.run()),
  )
  const failed = results.filter((result) => result.status === 'rejected')

  if (failed.length > 0) {
    for (const result of failed) {
      console.error('沙箱启动失败:', result.reason)
    }
    process.exit(1)
  }

  console.log('所有沙箱已就绪')
}

void main()
