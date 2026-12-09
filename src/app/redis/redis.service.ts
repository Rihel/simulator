import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
} from '@nestjs/common'
import type { RedisClientType } from '@redis/client'
import { REDIS_CLIENT, REDIS_SANDBOX_NAME } from './redis.constants.js'

export type TickSnapshot = {
  sandbox: string
  tick: number
  virtualTime: number
}

/**
 * 应用唯一碰 redis 的地方。应用只写裸 key，
 * 命名空间由沙箱在启动时注入，应用源码不需要感知。
 */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  constructor(
    @Inject(REDIS_CLIENT) private readonly client: RedisClientType,
    @Inject(REDIS_SANDBOX_NAME) private readonly sandbox: string,
  ) {}

  ping() {
    return this.client.ping()
  }

  /** 原子地记录最后一次 tick 和累计 tick 数 */
  async recordTick(tick: number, virtualTime: number) {
    const snapshot: TickSnapshot = {
      sandbox: this.sandbox,
      tick,
      virtualTime,
    }

    await this.client
      .multi()
      .set('last_tick', JSON.stringify(snapshot))
      .incr('tick_count')
      .exec()
  }

  async onApplicationShutdown() {
    try {
      await this.client.quit()
    } catch {
      this.client.destroy()
    }
  }
}
