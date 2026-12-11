import type { SandboxClock } from './clock.js'
import type { SandboxProxy } from './sandbox-proxy.js'
import { createScheduler, setScheduler } from './scheduler.js'

/**
 * 定时器统一走虚拟 deadline 调度器。
 * 业务拿到的 handle 是调度器返回的 id，clearTimeout/clearInterval 也走调度器。
 */
export async function registerTimers(sandboxProxy: SandboxProxy, clock: SandboxClock) {
  const scheduler = createScheduler(clock)
  setScheduler(scheduler)

  await sandboxProxy.proxy(setTimeout, {
    apply(_target, _thisArg, args) {
      const [callback, delay = 0, ...rest] = args
      return scheduler.setTimeout(() => callback(...rest), Number(delay))
    },
  })
  await sandboxProxy.proxy(setInterval, {
    apply(_target, _thisArg, args) {
      const [callback, interval = 0, ...rest] = args
      return scheduler.setInterval(() => callback(...rest), Number(interval))
    },
  })
  await sandboxProxy.proxy(clearTimeout, {
    apply(_target, _thisArg, args) {
      scheduler.clearTimeout(Number(args[0]))
    },
  })
  await sandboxProxy.proxy(clearInterval, {
    apply(_target, _thisArg, args) {
      scheduler.clearInterval(Number(args[0]))
    },
  })
}
