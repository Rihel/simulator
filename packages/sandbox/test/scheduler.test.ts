import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readClock } from '../src/preload/clock.js'
import { createScheduler } from '../src/preload/scheduler.js'

describe('SimulationScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('固定倍速下虚拟 timeout 精确映射到真实等待', () => {
    const clock = readClock({ SANDBOX_CLOCK_SPEED: '4', SANDBOX_CLOCK_START: '0' })
    const scheduler = createScheduler(clock)
    const handler = vi.fn<() => void>()

    scheduler.setTimeout(handler, 4000) // 虚拟 4000ms → 真实 1000ms
    vi.advanceTimersByTime(999)
    expect(handler).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('暂停期间不触发，恢复后按剩余虚拟时间执行', () => {
    const clock = readClock({ SANDBOX_CLOCK_SPEED: '4', SANDBOX_CLOCK_START: '0' })
    const scheduler = createScheduler(clock)
    const handler = vi.fn<() => void>()

    scheduler.setTimeout(handler, 4000)
    vi.advanceTimersByTime(500) // 已走 500ms 真实（=2000 虚拟），剩 2000 虚拟

    clock.pause()
    scheduler.pause()
    vi.advanceTimersByTime(10_000) // 暂停 10s 真实，不触发
    expect(handler).not.toHaveBeenCalled()

    clock.resume()
    scheduler.resume()
    vi.advanceTimersByTime(499)
    expect(handler).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('interval 周期触发，暂停不补发', () => {
    const clock = readClock({ SANDBOX_CLOCK_SPEED: '4', SANDBOX_CLOCK_START: '0' })
    const scheduler = createScheduler(clock)
    const handler = vi.fn<() => void>()

    scheduler.setInterval(handler, 1000) // 虚拟 1s → 真实 250ms
    vi.advanceTimersByTime(500)
    expect(handler).toHaveBeenCalledTimes(2)

    clock.pause()
    scheduler.pause()
    vi.advanceTimersByTime(5000)
    expect(handler).toHaveBeenCalledTimes(2) // 暂停期间不补发

    clock.resume()
    scheduler.resume()
    vi.advanceTimersByTime(250)
    expect(handler).toHaveBeenCalledTimes(3)
  })

  it('取消任务后不再执行', () => {
    const clock = readClock({ SANDBOX_CLOCK_SPEED: '4', SANDBOX_CLOCK_START: '0' })
    const scheduler = createScheduler(clock)
    const handler = vi.fn<() => void>()

    const id = scheduler.setTimeout(handler, 4000)
    scheduler.clearTimeout(id)
    vi.advanceTimersByTime(2000)
    expect(handler).not.toHaveBeenCalled()
  })
})
