import { existsSync } from 'node:fs'
import { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { SqliteResource } from '../src/resources/sqlite-resource.js'

describe('SqliteResource', () => {
  it('启动时创建数据库、执行 setup 并注入 DATABASE_URL', async () => {
    const resource = new SqliteResource({
      setup: [
        'CREATE TABLE sandbox_probe (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
        "INSERT INTO sandbox_probe (key, value) VALUES ('message', 'hello')",
      ],
    })

    const result = await resource.start({ sandboxName: 'test' })
    const url = result?.env?.DATABASE_URL
    expect(url).toMatch(/^file:/)

    const file = url!.replace(/^file:/, '')
    expect(existsSync(file)).toBe(true)
    expect(resource.file).toBe(file)

    const verification = new DataSource({
      type: 'better-sqlite3',
      database: file,
      synchronize: false,
    })
    await verification.initialize()
    try {
      const rows = (await verification.query(
        'SELECT value FROM sandbox_probe WHERE key = ?',
        ['message'],
      )) as Array<{ value: string }>
      expect(rows[0]?.value).toBe('hello')
    } finally {
      await verification.destroy()
    }

    await resource.stop()
    expect(existsSync(file)).toBe(false)
    expect(resource.file).toBeUndefined()
  })

  it('setup 失败时抛出异常且不留下句柄', async () => {
    const resource = new SqliteResource({ setup: ['NOT VALID SQL'] })

    await expect(resource.start({ sandboxName: 'test' })).rejects.toThrow()
    await expect(resource.stop()).resolves.toBeUndefined()
  })
})
