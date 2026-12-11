import { describe, expect, it, vi } from 'vitest'
import { SandboxStateMachine, type SandboxState } from '../src/sandbox-state.js'

describe('SandboxStateMachine', () => {
  it('默认状态是 idle', () => {
    expect(new SandboxStateMachine().state).toBe('idle')
  })

  it('走完正常生命周期', () => {
    const machine = new SandboxStateMachine()
    machine.transition('starting')
    machine.transition('ready')
    machine.transition('stopping')
    machine.transition('stopped')

    expect(machine.state).toBe('stopped')
  })

  it('拒绝非法迁移', () => {
    const machine = new SandboxStateMachine()

    expect(() => machine.transition('ready')).toThrow('非法状态迁移')
    expect(machine.state).toBe('idle')
  })

  it('启动失败进入 failed', () => {
    const machine = new SandboxStateMachine()
    machine.transition('starting')
    machine.transition('failed')

    expect(machine.state).toBe('failed')
  })

  it('ready 可暂停、恢复', () => {
    const machine = new SandboxStateMachine()
    machine.transition('starting')
    machine.transition('ready')
    machine.transition('paused')

    expect(machine.state).toBe('paused')

    machine.transition('ready')
    expect(machine.state).toBe('ready')
  })

  it('暂停态可以直接关闭', () => {
    const machine = new SandboxStateMachine()
    machine.transition('starting')
    machine.transition('ready')
    machine.transition('paused')
    machine.transition('stopping')
    machine.transition('stopped')

    expect(machine.state).toBe('stopped')
  })

  it('暂停态 worker 崩溃进入 failed', () => {
    const machine = new SandboxStateMachine()
    machine.transition('starting')
    machine.transition('ready')
    machine.transition('paused')
    machine.transition('failed')

    expect(machine.state).toBe('failed')
  })

  it('通知监听者，并可取消订阅', () => {
    const machine = new SandboxStateMachine()
    const listener = vi.fn<(state: SandboxState, previous: SandboxState) => void>()
    const off = machine.onChange(listener)

    machine.transition('starting')
    expect(listener).toHaveBeenCalledWith('starting', 'idle')

    off()
    machine.transition('ready')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
