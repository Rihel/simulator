import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common'
import dayjs from 'dayjs'
import { APP_NAME } from '../app.constants.js'

/** 演示用 tick：定时器会被 preload 按倍率缩放，日志时间是虚拟时间 */
@Injectable()
export class TickService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null
  private tick = 0

  constructor(@Inject(APP_NAME) private readonly name: string) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.tick += 1
      console.log(
        `[${this.name}] tick ${this.tick}`,
        dayjs().format('YYYY-MM-DD HH:mm:ss.SSS'),
      )
    }, 1000)
  }

  onApplicationShutdown() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
