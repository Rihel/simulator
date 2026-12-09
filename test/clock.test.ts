import { describe, expect, it } from 'vitest'
import { readClock } from '../src/preload/clock.js'

describe('readClock', () => {
  it('读取倍率和起点；0 倍速时时钟冻结', () => {
    const clock = readClock({
      SANDBOX_CLOCK_SPEED: '0',
      SANDBOX_CLOCK_START: '1700000000000',
    })

    expect(clock.speed).toBe(0)
    expect(clock.startTime).toBe(1700000000000)
    expect(clock.now()).toBe(1700000000000)
    expect(clock.now()).toBe(1700000000000)
  })

  it('缺失配置时默认 1 倍速、当前时间', () => {
    const before = Date.now()
    const clock = readClock({})
    const after = Date.now()

    expect(clock.speed).toBe(1)
    expect(clock.now()).toBeGreaterThanOrEqual(before)
    expect(clock.now()).toBeLessThanOrEqual(after + 5)
  })

  it('非法倍率回落到 1', () => {
    expect(readClock({ SANDBOX_CLOCK_SPEED: 'abc' }).speed).toBe(1)
  })

  it('0 与负数以外的倍率按倍率推进', () => {
    const clock = readClock({
      SANDBOX_CLOCK_SPEED: '2',
      SANDBOX_CLOCK_START: '1000',
    })
    expect(clock.speed).toBe(2)
    expect(clock.now()).toBeGreaterThanOrEqual(1000)
  })
})
