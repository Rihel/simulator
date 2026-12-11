import type { SandboxProxy } from './sandbox-proxy.js'

/** 挂在 globalThis 上，让 harness 能拿到 preload 里创建的时钟 */
const CLOCK_KEY = Symbol.for('simulator.clock')

export type SandboxClock = {
  /** 时间流速倍率（实验定义时确定，不可改）；0 表示冻结 */
  readonly speed: number
  /** 沙箱时钟起点（毫秒时间戳） */
  readonly startTime: number
  /** 当前虚拟时间（毫秒时间戳） */
  now: () => number
  /** 是否处于暂停 */
  isPaused: () => boolean
  /** 暂停：冻结虚拟时间 */
  pause: () => void
  /** 恢复：自己量出暂停掉的真实时长并扣除，虚拟时间接着走 */
  resume: () => void
}

export function setClock(clock: SandboxClock): void {
  ;(globalThis as any)[CLOCK_KEY] = clock
}

export function getClock(): SandboxClock | undefined {
  return (globalThis as any)[CLOCK_KEY]
}

/** 从环境变量读取时钟配置；缺失或非法时回落到 1 倍速、当前时间 */
export function readClock(env: NodeJS.ProcessEnv = process.env): SandboxClock {
  const speed = Number(env.SANDBOX_CLOCK_SPEED ?? 1)
  const start = Number(env.SANDBOX_CLOCK_START ?? NaN)

  const clockSpeed = Number.isFinite(speed) ? speed : 1
  const clockStart = Number.isFinite(start) ? start : Date.now()

  // 必须在 install 之前抓真实时间，否则拿到的是代理
  const realNow = Date.now.bind(Date)
  let epoch = realNow()
  let pausedVirtual: number | null = null
  let pausedAtReal: number | null = null

  const now = () => {
    if (pausedVirtual !== null) {
      return pausedVirtual
    }
    return Math.trunc(clockStart + (realNow() - epoch) * clockSpeed)
  }

  return {
    speed: clockSpeed,
    startTime: clockStart,
    now,
    isPaused: () => pausedVirtual !== null,
    pause: () => {
      if (pausedVirtual === null) {
        pausedVirtual = now()
        pausedAtReal = realNow()
      }
    },
    resume: () => {
      if (pausedVirtual === null) {
        return
      }
      epoch += realNow() - (pausedAtReal ?? realNow())
      pausedVirtual = null
      pausedAtReal = null
    },
  }
}

/** 用虚拟时钟注册假 Date */
export async function registerDateClock(sandboxProxy: SandboxProxy, clock: SandboxClock) {
  await sandboxProxy.proxy(Date, {
    // new Date()：只有零参数才伪造；显式时间原样返回
    construct(target, args, newTarget) {
      if (args.length === 0) {
        return Reflect.construct(target, [clock.now()], newTarget)
      }
      return Reflect.construct(target, args, newTarget)
    },
    // Date()：不带 new 时返回当前时间的字符串
    apply() {
      return new Date().toString()
    },
    staticMethods: {
      now() {
        return clock.now()
      },
    },
  })
}
