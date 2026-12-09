import { fileURLToPath } from 'node:url'
import { createClient } from '@redis/client'
import { execaSync } from 'execa'
import { DataSource } from 'typeorm'
import { RedisResource } from './resources/redis-resource.js'
import { SqliteResource } from './resources/sqlite-resource.js'
import { Sandbox } from './sandbox.js'

const PROBE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS sandbox_probe (key TEXT PRIMARY KEY, value TEXT NOT NULL)'

/** preload 用这个 mock 劫持 @redis/client，在 createClient 时注入 REDIS_KEY_PREFIX */
const REDIS_CLIENT_MOCK = fileURLToPath(
  new URL(
    `./mocks/redis-client.${import.meta.url.endsWith('.ts') ? 'ts' : 'js'}`,
    import.meta.url,
  ),
)

/** 观察窗口：真实时间 2.5s，足够 A 跑 2 个 tick、B 跑 10 个 tick */
const HOLD_MS = 2500

type SandboxConfig = {
  name: string
  speed: number
  startTime: number
  redisKeyPrefix: string
}

/**
 * 同一个 app 代码，三处差异全部来自沙箱配置：
 * 时间倍速、虚拟起点、redis key 前缀。
 */
const CONFIGS: SandboxConfig[] = [
  {
    name: 'A',
    speed: 1,
    startTime: Date.parse('2024-01-01T00:00:00.000Z'),
    redisKeyPrefix: 'sim:A:',
  },
  {
    name: 'B',
    speed: 4,
    startTime: Date.parse('2025-06-01T00:00:00.000Z'),
    redisKeyPrefix: 'sim:B:',
  },
]

type Runtime = {
  config: SandboxConfig
  sandbox: Sandbox
  redis: RedisResource
  sqlite: SqliteResource
  readyAt: number
}

type TickSnapshot = {
  sandbox: string
  tick: number
  virtualTime: number
}

type RedisSnapshot = {
  lastTick: TickSnapshot
  tickCount: number
}

type Snapshot = {
  runtime: Runtime
  redis: RedisSnapshot
  databaseMessage: string
}

type Check = {
  ok: boolean
  message: string
}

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

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function createRuntime(
  config: SandboxConfig,
  sharedRedisUrl: string,
): Runtime {
  const seed = `hello from sandbox ${config.name}`
  const sqlite = new SqliteResource({
    setup: [
      PROBE_TABLE_SQL,
      `INSERT INTO sandbox_probe (key, value) VALUES ('message', ${sqlString(seed)})`,
    ],
  })
  // 两个沙箱连同一个 redis-server，只靠注入的 key 前缀隔离命名空间
  const redis = new RedisResource({
    url: sharedRedisUrl,
    keyPrefix: config.redisKeyPrefix,
  })

  const sandbox = new Sandbox({
    name: config.name,
    clock: { speed: config.speed, startTime: config.startTime },
    // 应用代码不认识 redis 前缀；由沙箱在 worker 启动前劫持 @redis/client 注入
    modules: { '@redis/client': REDIS_CLIENT_MOCK },
    resources: [sqlite, redis],
  })
  sandbox.onChange((state) => {
    console.log(`[${config.name}] state: ${state}`)
  })

  return { config, sandbox, redis, sqlite, readyAt: 0 }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function printPlan(runtimes: Runtime[]) {
  console.log('仿真示例：同一份 app 代码，差异全部由沙箱配置注入')
  console.log(
    'redis key 前缀由 preload 劫持 @redis/client 注入，两个沙箱共享一个 redis-server，app 无感知',
  )
  for (const { config } of runtimes) {
    console.log(
      `  [${config.name}] speed=${config.speed}x`,
      `start=${new Date(config.startTime).toISOString()}`,
      `redisPrefix=${config.redisKeyPrefix}`,
    )
  }
}

async function listRedisKeys(url: string): Promise<string[]> {
  const client = createClient({
    url,
    socket: { connectTimeout: 1000, reconnectStrategy: false },
  })
  client.on('error', () => {})

  try {
    await client.connect()
    return await client.keys('*')
  } finally {
    try {
      await client.quit()
    } catch {
      client.destroy()
    }
  }
}

async function inspectRedis(runtime: Runtime): Promise<RedisSnapshot> {
  const url = runtime.redis.url
  if (!url) {
    throw new Error(`[${runtime.config.name}] redis 尚未启动`)
  }

  const client = createClient({
    url,
    socket: { connectTimeout: 1000, reconnectStrategy: false },
  })
  client.on('error', () => {})

  try {
    await client.connect()
    const prefix = runtime.config.redisKeyPrefix
    const [lastTickRaw, tickCountRaw] = await client.mGet([
      `${prefix}last_tick`,
      `${prefix}tick_count`,
    ])

    if (!lastTickRaw) {
      throw new Error(`[${runtime.config.name}] 找不到 ${prefix}last_tick`)
    }

    return {
      lastTick: JSON.parse(lastTickRaw) as TickSnapshot,
      tickCount: Number(tickCountRaw),
    }
  } finally {
    try {
      await client.quit()
    } catch {
      client.destroy()
    }
  }
}

async function inspectSqlite(runtime: Runtime): Promise<string> {
  const file = runtime.sqlite.file
  if (!file) {
    throw new Error(`[${runtime.config.name}] sqlite 尚未启动`)
  }

  const dataSource = new DataSource({
    type: 'better-sqlite3',
    database: file,
    synchronize: false,
    logging: false,
  })
  await dataSource.initialize()

  try {
    const rows = (await dataSource.query(
      'SELECT value FROM sandbox_probe WHERE key = ?',
      ['message'],
    )) as Array<{ value: string }>
    return rows[0]?.value ?? ''
  } finally {
    await dataSource.destroy()
  }
}

function check(ok: boolean, message: string): Check {
  return { ok, message }
}

function verify(
  snapshots: Snapshot[],
  sharedKeys: string[],
  now: number,
): Check[] {
  const checks: Check[] = []
  const prefixes = snapshots.map((item) => item.runtime.config.redisKeyPrefix)

  const expectedKeys = snapshots
    .flatMap((item) => [
      `${item.runtime.config.redisKeyPrefix}last_tick`,
      `${item.runtime.config.redisKeyPrefix}tick_count`,
    ])
    .sort()
  const actualKeys = [...sharedKeys].sort()
  checks.push(
    check(
      actualKeys.length === expectedKeys.length &&
        actualKeys.every((key, index) => key === expectedKeys[index]),
      `共享 redis 只包含各沙箱前缀的 ${actualKeys.length} 个 key：${actualKeys.join(', ') || '(空)'}`,
    ),
  )

  checks.push(
    check(
      new Set(prefixes).size === prefixes.length,
      `各沙箱的 redis 前缀互不相同：${prefixes.join(', ')}`,
    ),
  )

  const unknownKeys = actualKeys.filter(
    (key) => !prefixes.some((prefix) => key.startsWith(prefix)),
  )
  checks.push(
    check(
      unknownKeys.length === 0,
      `共享 redis 中没有无主 key${unknownKeys.length ? `：${unknownKeys.join(', ')}` : ''}`,
    ),
  )

  const urls = snapshots.map((item) => item.runtime.redis.url)
  checks.push(
    check(
      urls.every(Boolean) && new Set(urls).size === 1,
      `两个沙箱使用同一个 redis 进程：${urls[0] ?? '(未知)'}`,
    ),
  )

  for (const snapshot of snapshots) {
    const { runtime, redis, databaseMessage } = snapshot
    const { config } = runtime
    const prefix = config.redisKeyPrefix
    const ownKeys = sharedKeys.filter((key) => key.startsWith(prefix))

    checks.push(
      check(
        ownKeys.length === 2 &&
          ownKeys.includes(`${prefix}last_tick`) &&
          ownKeys.includes(`${prefix}tick_count`),
        `[${config.name}] 共享 redis 中 ${prefix} 前缀下只有自己的 2 个 key：${ownKeys.join(', ')}`,
      ),
    )

    checks.push(
      check(
        redis.lastTick.sandbox === config.name,
        `[${config.name}] redis 记录来自同一个沙箱：${redis.lastTick.sandbox}`,
      ),
    )
    checks.push(
      check(
        redis.tickCount === redis.lastTick.tick + 1,
        `[${config.name}] tick_count=${redis.tickCount} 与 last_tick.tick=${redis.lastTick.tick} 一致`,
      ),
    )

    const elapsed = Math.max(now - runtime.readyAt, 1)
    const virtualElapsed = redis.lastTick.virtualTime - config.startTime
    const observedSpeed = virtualElapsed / elapsed
    const minSpeed = config.speed * 0.7
    const maxSpeed = config.speed * 1.5
    checks.push(
      check(
        observedSpeed >= minSpeed && observedSpeed <= maxSpeed,
        `[${config.name}] 虚拟时钟从 ${new Date(config.startTime).toISOString()} 起以 ${observedSpeed.toFixed(2)}x 前进（期望 ${config.speed}x）`,
      ),
    )

    checks.push(
      check(
        new Date(redis.lastTick.virtualTime).getUTCFullYear() ===
          new Date(config.startTime).getUTCFullYear(),
        `[${config.name}] 虚拟时间落在 ${new Date(redis.lastTick.virtualTime).toISOString()}`,
      ),
    )

    const expectedMessage = `hello from sandbox ${config.name}`
    checks.push(
      check(
        databaseMessage === expectedMessage,
        `[${config.name}] sqlite 种子数据：${databaseMessage}`,
      ),
    )
  }

  const files = snapshots.map((item) => item.runtime.sqlite.file)
  checks.push(
    check(
      files.every(Boolean) && new Set(files).size === files.length,
      `每个沙箱使用独立的 sqlite 文件：${files.join(', ')}`,
    ),
  )

  const first = snapshots[0]
  const second = snapshots[1]
  if (first && second) {
    const firstPrefix = first.runtime.config.redisKeyPrefix
    const secondPrefix = second.runtime.config.redisKeyPrefix
    const firstKeys = sharedKeys.filter((key) => key.startsWith(firstPrefix))
    const secondKeys = sharedKeys.filter((key) => key.startsWith(secondPrefix))
    checks.push(
      check(
        firstKeys.every((key) => !secondKeys.includes(key)),
        `[${first.runtime.config.name}] / [${second.runtime.config.name}] 的 redis key 互不重叠`,
      ),
    )
    checks.push(
      check(
        second.redis.lastTick.tick > first.redis.lastTick.tick,
        `倍速更高的 ${second.runtime.config.name} 观测到更多 tick：${second.redis.lastTick.tick} > ${first.redis.lastTick.tick}`,
      ),
    )
    checks.push(
      check(
        second.redis.lastTick.virtualTime > first.redis.lastTick.virtualTime,
        `起始时间更晚的 ${second.runtime.config.name} 虚拟时间更晚：${new Date(second.redis.lastTick.virtualTime).toISOString()} > ${new Date(first.redis.lastTick.virtualTime).toISOString()}`,
      ),
    )
  }

  return checks
}

function printChecks(checks: Check[]) {
  console.log('\n=== sandbox 隔离性验收 ===')
  for (const item of checks) {
    console.log(`${item.ok ? '[PASS]' : '[FAIL]'} ${item.message}`)
  }

  const passed = checks.filter((item) => item.ok).length
  console.log(
    `\n${passed === checks.length ? '验收通过' : '验收失败'}：${passed}/${checks.length}`,
  )
}

async function closeAll(runtimes: Runtime[]) {
  await Promise.all(
    runtimes.map(async (runtime) => {
      try {
        await runtime.sandbox.close()
      } catch (error) {
        console.error(`[${runtime.config.name}] 关闭失败:`, error)
      }
    }),
  )
}

async function main() {
  if (!hasRedis()) {
    console.error('本示例需要本地 redis-server，请先安装并确保在 PATH 中')
    process.exitCode = 1
    return
  }

  const sharedRedis = new RedisResource()
  const runtimes: Runtime[] = []
  let closing = false

  const shutdown = async (signal: NodeJS.Signals) => {
    if (closing) return
    closing = true
    console.log(`\n收到 ${signal}，关闭所有沙箱...`)
    await closeAll(runtimes)
    await sharedRedis.stop()
    process.exit(0)
  }
  process.once('SIGINT', () => void shutdown('SIGINT'))
  process.once('SIGTERM', () => void shutdown('SIGTERM'))

  try {
    const sharedEnv = await sharedRedis.start({ sandboxName: 'shared' })
    const sharedRedisUrl = sharedEnv?.env?.REDIS_URL
    if (!sharedRedisUrl) {
      throw new Error('共享 redis 没有返回 REDIS_URL')
    }
    console.log(`共享 redis 已启动：${sharedRedisUrl}`)

    runtimes.push(
      ...CONFIGS.map((config) => createRuntime(config, sharedRedisUrl)),
    )
    printPlan(runtimes)

    const results = await Promise.allSettled(
      runtimes.map(async (runtime) => {
        await runtime.sandbox.run()
        runtime.readyAt = Date.now()
      }),
    )
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    if (failures.length > 0) {
      for (const failure of failures) {
        console.error('沙箱启动失败:', failure.reason)
      }
      process.exitCode = 1
      return
    }

    console.log(`\n所有沙箱已就绪，等待 ${HOLD_MS}ms 观察时钟和 redis 写入...`)
    await sleep(HOLD_MS)

    const now = Date.now()
    const sharedKeys = await listRedisKeys(sharedRedisUrl)
    const snapshots: Snapshot[] = []
    for (const runtime of runtimes) {
      snapshots.push({
        runtime,
        redis: await inspectRedis(runtime),
        databaseMessage: await inspectSqlite(runtime),
      })
    }

    const checks = verify(snapshots, sharedKeys, now)
    printChecks(checks)
    process.exitCode = checks.every((item) => item.ok) ? 0 : 1
  } catch (error) {
    console.error('验收执行失败:', error)
    process.exitCode = 1
  } finally {
    await closeAll(runtimes)
    await sharedRedis.stop()
  }
}

void main()
