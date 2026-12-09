import {
  Inject,
  Injectable,
  Optional,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common'
import dayjs from 'dayjs'
import { APP_NAME } from '../app.constants.js'
import { RedisService } from '../redis/redis.service.js'

/**
 * 演示用 tick：定时器会被 preload 按倍率缩放，日志时间是虚拟时间。
 * 应用代码不关心沙箱名、倍速、前缀，全部由启动它的沙箱配置决定。
 */
@Injectable()
export class TickService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private timer: NodeJS.Timeout | null = null
  private tick = 0

  constructor(
    @Inject(APP_NAME) private readonly name: string,
    @Optional() @Inject(RedisService) private readonly redis?: RedisService,
  ) {}

  onApplicationBootstrap() {
    this.emitTick()
    this.timer = setInterval(() => {
      this.tick += 1
      this.emitTick()
    }, 1000)
  }

  onApplicationShutdown() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private emitTick() {
    const virtualTime = Date.now()
    console.log(
      `[${this.name}] tick ${this.tick}`,
      dayjs(virtualTime).format('YYYY-MM-DD HH:mm:ss.SSS'),
    )

    // 写 redis 失败只告警，不能拖垮 tick 本身
    void this.redis?.recordTick(this.tick, virtualTime).catch((error) => {
      console.error(`[${this.name}] 记录 tick 到 redis 失败:`, error)
    })
  }
}
