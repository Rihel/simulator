import { rmSync } from 'node:fs'
import path from 'node:path'
import { temporaryDirectory } from 'tempy'
import { DataSource } from 'typeorm'
import type { SandboxResource, SandboxResourceStartResult } from './types.js'

export type SqliteResourceOptions = {
  name?: string
  /** 注入子进程的环境变量名，默认 DATABASE_URL */
  envKey?: string
  /** 建表/种子 SQL，按顺序执行 */
  setup?: string[]
}

/**
 * 每个沙箱一个独立的临时 SQLite 文件，子进程通过 DATABASE_URL 使用。
 * 资源本身用 TypeORM 建库和写种子，worker 里再用 TypeORM 连接同一个文件。
 */
export class SqliteResource implements SandboxResource {
  readonly name: string
  private dir: string | null = null
  private dataSource: DataSource | null = null
  private currentFile: string | null = null

  constructor(private options: SqliteResourceOptions = {}) {
    this.name = options.name ?? 'sqlite'
  }

  /** 启动后的数据库文件；未启动或已停止时为 undefined */
  get file(): string | undefined {
    return this.currentFile ?? undefined
  }

  async start(): Promise<SandboxResourceStartResult> {
    const dir = temporaryDirectory({ prefix: 'sandbox-sqlite-' })
    const file = path.join(dir, 'sandbox.db')
    const dataSource = new DataSource({
      type: 'better-sqlite3',
      database: file,
      synchronize: false,
      logging: false,
    })

    try {
      await dataSource.initialize()
      for (const sql of this.options.setup ?? []) {
        await dataSource.query(sql)
      }
      this.dir = dir
      this.dataSource = dataSource
      this.currentFile = file
    } catch (error) {
      await dataSource.destroy().catch(() => {
        // 初始化失败时连接可能还没建立，忽略销毁异常
      })
      rmSync(dir, { recursive: true, force: true })
      throw error
    }

    return {
      env: {
        [this.options.envKey ?? 'DATABASE_URL']: `file:${file}`,
      },
    }
  }

  async stop(): Promise<void> {
    try {
      if (this.dataSource) {
        await this.dataSource.destroy()
        this.dataSource = null
      }
    } finally {
      this.currentFile = null
      if (this.dir) {
        rmSync(this.dir, { recursive: true, force: true })
        this.dir = null
      }
    }
  }
}
