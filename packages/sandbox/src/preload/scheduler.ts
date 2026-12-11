import type { SandboxClock } from './clock.js'

const SCHEDULER_KEY = Symbol.for('simulator.scheduler')

/** 虚拟定时器调度器：维护虚拟 deadline，用单个真实闹钟唤醒 */
export type SimulationScheduler = {
  setTimeout(callback: () => void, delay: number): number
  setInterval(callback: () => void, interval: number): number
  clearTimeout(id: number): void
  clearInterval(id: number): void
  /** 暂停：清掉真实闹钟，虚拟任务都不再触发 */
  pause(): void
  /** 恢复：按剩余虚拟时间重新排真实闹钟 */
  resume(): void
}

export function setScheduler(scheduler: SimulationScheduler): void {
  ;(globalThis as any)[SCHEDULER_KEY] = scheduler
}

export function getScheduler(): SimulationScheduler | undefined {
  return (globalThis as any)[SCHEDULER_KEY]
}

type Task = {
  id: number
  deadline: number
  callback: () => void
  /** 有值 = interval 任务 */
  interval?: number
}

/** 把 interval 推进到 now 之后的下一个虚拟 tick（跳过错过的，避免恢复瞬间补发一堆） */
function nextIntervalDeadline(deadline: number, now: number, interval: number): number {
  const missed = Math.max(1, Math.ceil((now - deadline) / interval))
  return deadline + missed * interval
}

export function createScheduler(clock: SandboxClock): SimulationScheduler {
  // 必须在 hijack 之前抓真实定时器（调用方保证：createScheduler 在 proxy 前执行）
  const realSetTimeout: typeof setTimeout = globalThis.setTimeout.bind(globalThis)
  const realClearTimeout: typeof clearTimeout = globalThis.clearTimeout.bind(globalThis)

  const tasks = new Map<number, Task>()
  let nextId = 1
  let wakeTimer: ReturnType<typeof setTimeout> | null = null

  const clearWake = () => {
    if (wakeTimer !== null) {
      realClearTimeout(wakeTimer)
      wakeTimer = null
    }
  }

  const runDue = () => {
    const now = clock.now()
    const due: Task[] = []
    for (const task of tasks.values()) {
      if (task.deadline <= now) {
        due.push(task)
      }
    }

    try {
      for (const task of due) {
        if (task.interval !== undefined) {
          task.deadline = nextIntervalDeadline(task.deadline, now, task.interval)
          task.callback()
        } else {
          tasks.delete(task.id)
          task.callback()
        }
      }
    } finally {
      scheduleNext()
    }
  }

  const scheduleNext = () => {
    clearWake()
    // 时钟冻结（0 倍速）或暂停：虚拟时间不前进，虚拟任务永不触发
    if (clock.speed <= 0 || clock.isPaused()) {
      return
    }

    let min: Task | undefined
    for (const task of tasks.values()) {
      if (!min || task.deadline < min.deadline) {
        min = task
      }
    }
    if (!min) {
      return
    }

    const realDelay = Math.max(0, (min.deadline - clock.now()) / clock.speed)
    wakeTimer = realSetTimeout(() => {
      wakeTimer = null
      runDue()
    }, realDelay)
  }

  return {
    setTimeout(callback, delay) {
      const id = nextId++
      tasks.set(id, { id, deadline: clock.now() + delay, callback })
      scheduleNext()
      return id
    },
    setInterval(callback, interval) {
      const id = nextId++
      tasks.set(id, { id, deadline: clock.now() + interval, callback, interval })
      scheduleNext()
      return id
    },
    clearTimeout(id) {
      tasks.delete(id)
      scheduleNext()
    },
    clearInterval(id) {
      tasks.delete(id)
      scheduleNext()
    },
    pause() {
      clearWake()
    },
    resume() {
      scheduleNext()
    },
  }
}
