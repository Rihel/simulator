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
  it('启动独立的 redis-server，注入 REDIS_URL / REDIS_KEY_PREFIX，stop 后关闭', async () => {
    const resource = new RedisResource({ keyPrefix: 'test:prefix:' })

    const result = await resource.start({ sandboxName: 'test' })
    const url = result?.env?.REDIS_URL
    const prefix = result?.env?.REDIS_KEY_PREFIX
    expect(url).toMatch(/^redis:\/\/127\.0\.0\.1:\d+$/)
    expect(prefix).toBe('test:prefix:')
    expect(resource.url).toBe(url)
    if (!url || !prefix) {
      throw new Error('redis resource 没有注入连接信息')
    }

    const client = createClient({
      url,
      keyPrefix: prefix,
      socket: { connectTimeout: 1000, reconnectStrategy: false },
    })
    client.on('error', () => {})

    const raw = createClient({
      url,
      socket: { connectTimeout: 1000, reconnectStrategy: false },
    })
    raw.on('error', () => {})

    try {
      await client.connect()
      await raw.connect()
      await expect(client.ping()).resolves.toBe('PONG')

      await client.set('probe', 'hello')
      await expect(raw.keys('*')).resolves.toEqual(['test:prefix:probe'])
      await expect(raw.get('test:prefix:probe')).resolves.toBe('hello')
    } finally {
      await client.quit().catch(() => client.destroy())
      await raw.quit().catch(() => raw.destroy())
      await resource.stop()
    }

    expect(resource.url).toBeUndefined()
  }, 5000)

  it('未配置前缀时默认按沙箱名隔离', async () => {
    const resource = new RedisResource({ url: 'redis://127.0.0.1:1' })

    const result = await resource.start({ sandboxName: 'alpha' })
    expect(result?.env?.REDIS_KEY_PREFIX).toBe('alpha:')

    await resource.stop()
  })

  it('传 url 时复用已有 redis，不拉起新进程，stop 不关闭它', async () => {
    const resource = new RedisResource({
      url: 'redis://127.0.0.1:1',
      keyPrefix: 'shared:test:',
    })

    const result = await resource.start({ sandboxName: 'test' })
    expect(result?.env?.REDIS_URL).toBe('redis://127.0.0.1:1')
    expect(result?.env?.REDIS_KEY_PREFIX).toBe('shared:test:')
    expect(resource.url).toBe('redis://127.0.0.1:1')

    await resource.stop()
    expect(resource.url).toBeUndefined()
  })
})
