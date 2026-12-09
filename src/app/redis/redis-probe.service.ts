import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
} from '@nestjs/common'
import type { RedisClientType } from '@redis/client'
import { REDIS_CLIENT } from './redis.constants.js'

@Injectable()
export class RedisProbeService implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClientType) {}

  ping() {
    return this.client.ping()
  }

  async onApplicationShutdown() {
    try {
      await this.client.quit()
    } catch {
      this.client.destroy()
    }
  }
}
