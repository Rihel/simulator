import { describe, expect, it } from 'vitest'
import { Sandbox } from '../src/sandbox.js'

const clock = () => ({ speed: 1, startTime: Date.now() })

describe('Sandbox 生命周期', () => {
  it('资源启动失败 → failed，并回滚已启动的资源', async () => {
    const stopped: string[] = []
    const states: string[] = []

    const sandbox = new Sandbox({
      name: 'failing',
      clock: clock(),
      resources: [
        {
          name: 'ok',
          start: () => {},
          stop: () => {
            stopped.push('ok')
          },
        },
        {
          name: 'bad',
          start: () => {
            throw new Error('resource boom')
          },
          stop: () => {},
        },
      ],
    })
    sandbox.onChange((state) => states.push(state))

    await expect(sandbox.run()).rejects.toThrow('resource boom')

    expect(sandbox.state).toBe('failed')
    expect(stopped).toEqual(['ok'])
    expect(states).toEqual(['starting', 'failed'])
  })

  it('非 idle 状态不能再次 run', async () => {
    const sandbox = new Sandbox({
      name: 'twice',
      clock: clock(),
      resources: [
        {
          name: 'bad',
          start: () => {
            throw new Error('boom')
          },
          stop: () => {},
        },
      ],
    })

    await expect(sandbox.run()).rejects.toThrow('boom')
    await expect(sandbox.run()).rejects.toThrow('只能从 idle 启动')
  })

  it('idle 状态 close 直接进入 stopped', async () => {
    const sandbox = new Sandbox({ name: 'idle', clock: clock() })

    await sandbox.close()
    expect(sandbox.state).toBe('stopped')
  })

  it('failed 之后 close 幂等', async () => {
    const sandbox = new Sandbox({
      name: 'close-after-fail',
      clock: clock(),
      resources: [
        {
          name: 'bad',
          start: () => {
            throw new Error('boom')
          },
          stop: () => {},
        },
      ],
    })

    await expect(sandbox.run()).rejects.toThrow('boom')

    await sandbox.close()
    await sandbox.close()

    expect(sandbox.state).toBe('failed')
  })
})
