import { createClient } from '@redis/client'
import { execaSync } from 'execa'
import { describe, expect, it } from 'vitest'
import { RedisResource } from '../src/resources/redis-resource.js'

const hasRedis =
  execaSync('redis-server', ['--version'], {
    stdio: 'ignore',
    reject: false,
  }).exitCode === 0

describe.skipIf(!hasRedis)('RedisResource', () => {
  it('启动独立的 redis-server，注入 REDIS_URL，stop 后关闭', async () => {
    const resource = new RedisResource()

    const result = await resource.start({ sandboxName: 'test' })
    const url = result?.env?.REDIS_URL
    expect(url).toMatch(/^redis:\/\/127\.0\.0\.1:\d+$/)

    const client = createClient({
      url: url!,
      socket: { connectTimeout: 1000, reconnectStrategy: false },
    })
    client.on('error', () => {})

    try {
      await client.connect()
      await expect(client.ping()).resolves.toBe('PONG')
    } finally {
      try {
        await client.quit()
      } catch {
        client.destroy()
      }
      await resource.stop()
    }
  }, 5000)
})
