import { describe, expect, it, vi } from 'vitest'
import { ResourceTracker } from '../src/common/resource-tracker.js'

describe('ResourceTracker', () => {
  it('track 执行工厂，dispose 按 LIFO 释放', async () => {
    const order: string[] = []
    const tracker = new ResourceTracker()

    await tracker.track(() => {
      order.push('open A')
      return () => {
        order.push('close A')
      }
    })
    await tracker.track(() => {
      order.push('open B')
      return () => {
        order.push('close B')
      }
    })

    await tracker.dispose()

    expect(order).toEqual(['open A', 'open B', 'close B', 'close A'])
  })

  it('支持函数、{ dispose }、Symbol.dispose 三种资源', async () => {
    const closed: string[] = []
    const tracker = new ResourceTracker()

    await tracker.track(() => () => {
      closed.push('function')
    })
    await tracker.track(() => ({
      dispose: () => {
        closed.push('object')
      },
    }))
    await tracker.track(() => ({
      [Symbol.dispose]: () => {
        closed.push('symbol')
      },
    }))

    await tracker.dispose()

    expect(closed).toEqual(['symbol', 'object', 'function'])
  })

  it('支持异步清理函数', async () => {
    const closed: string[] = []
    const tracker = new ResourceTracker()

    await tracker.track(() => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      closed.push('async')
    })

    await tracker.dispose()
    expect(closed).toEqual(['async'])
  })

  it('工厂抛错时释放已追踪资源，并抛出原始异常', async () => {
    const cleanup = vi.fn<() => void>()
    const tracker = new ResourceTracker()

    await tracker.track(() => cleanup)

    await expect(
      tracker.track(() => {
        throw new Error('acquire failed')
      }),
    ).rejects.toThrow('acquire failed')

    expect(cleanup).toHaveBeenCalledTimes(1)
  })

  it('dispose 中单个清理抛错不影响其它资源，最后抛 AggregateError', async () => {
    const closed: string[] = []
    const tracker = new ResourceTracker()

    await tracker.track(() => () => {
      throw new Error('dispose failed')
    })
    await tracker.track(() => () => {
      closed.push('later')
    })

    await expect(tracker.dispose()).rejects.toThrow(AggregateError)
    expect(closed).toEqual(['later'])
  })

  it('dispose 之后可以继续 track', async () => {
    const closed: string[] = []
    const tracker = new ResourceTracker()

    await tracker.track(() => () => {
      closed.push('first')
    })
    await tracker.dispose()

    await tracker.track(() => () => {
      closed.push('second')
    })
    await tracker.dispose()

    expect(closed).toEqual(['first', 'second'])
  })
})
