import type { SandboxClock } from './clock.js'
import type { SandboxProxy } from './sandbox-proxy.js'

/** Node 的延时上限，超过会被当成 1ms，所以先夹住 */
const MAX_TIMER_DELAY = 2 ** 31 - 1

/** 调用方自己的流速策略：虚拟时间里的延时 -> 真实时间里的延时 */
function toRealDelay(delay: number, speed: number): number {
  if (!Number.isFinite(delay) || delay <= 0) {
    return 0
  }
  // 时钟冻结：时间不再前进，定时器自然永远不会触发（挂到 Node 允许的最大延时上）
  if (speed <= 0) {
    return MAX_TIMER_DELAY
  }
  return Math.min(Math.round(delay / speed), MAX_TIMER_DELAY)
}

/** 定时器统一走 sandboxProxy.proxy 的 apply 钩子，延时换算在调用时完成 */
export async function registerTimers(
  sandboxProxy: SandboxProxy,
  clock: SandboxClock,
) {
  const scaleArgs = (target: any, thisArg: any, args: any[]) => {
    const [callback, delay = 0, ...rest] = args
    return Reflect.apply(target, thisArg, [
      callback,
      toRealDelay(Number(delay), clock.speed),
      ...rest,
    ])
  }

  await sandboxProxy.proxy(setTimeout, { apply: scaleArgs })
  await sandboxProxy.proxy(setInterval, { apply: scaleArgs })
}
