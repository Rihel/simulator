import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common'
import dayjs from 'dayjs'
import { APP_NAME } from '../app.constants.js'

/**
 * 演示用 tick：定时器会被 preload 按倍率缩放，日志时间是虚拟时间。
 * 应用代码不关心沙箱名、倍速，全部由启动它的沙箱配置决定。
 */
@Injectable()
export class TickService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null
  private tick = 0

  constructor(@Inject(APP_NAME) private readonly name: string) {}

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
    console.log(
      `[${this.name}] tick ${this.tick}`,
      dayjs(Date.now()).format('YYYY-MM-DD HH:mm:ss.SSS'),
    )
  }
}
