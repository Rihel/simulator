import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Sandbox } from '../src/sandbox.js'

const clock = () => ({ speed: 1, startTime: Date.now() })
const entry = fileURLToPath(new URL('./fixtures/noop-worker.ts', import.meta.url))
const exitEntry = fileURLToPath(new URL('./fixtures/exit-worker.ts', import.meta.url))

describe('Sandbox 生命周期', () => {
  it('worker 在 ready 之前退出 → failed', async () => {
    const states: string[] = []
    const sandbox = new Sandbox({ name: 'failing', entry: exitEntry, clock: clock() })
    sandbox.on('state:change', (state) => states.push(state))

    await expect(sandbox.run()).rejects.toThrow('worker 在 ready 之前退出')

    expect(sandbox.state).toBe('failed')
    expect(states).toEqual(['starting', 'failed'])
  })

  it('非 idle 状态不能再次 run', async () => {
    const sandbox = new Sandbox({ name: 'twice', entry: exitEntry, clock: clock() })

    await expect(sandbox.run()).rejects.toThrow('worker 在 ready 之前退出')
    await expect(sandbox.run()).rejects.toThrow('只能从 idle 启动')
  })

  it('idle 状态 close 直接进入 stopped', async () => {
    const sandbox = new Sandbox({ name: 'idle', entry, clock: clock() })

    await sandbox.close()
    expect(sandbox.state).toBe('stopped')
  })

  it('failed 之后 close 幂等', async () => {
    const sandbox = new Sandbox({ name: 'close-after-fail', entry: exitEntry, clock: clock() })

    await expect(sandbox.run()).rejects.toThrow('worker 在 ready 之前退出')

    await sandbox.close()
    await sandbox.close()

    expect(sandbox.state).toBe('failed')
  })
})
