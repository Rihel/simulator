export const SANDBOX_STATES = [
  'idle',
  'starting',
  'ready',
  'paused',
  'stopping',
  'stopped',
  'failed',
] as const

export type SandboxState = (typeof SANDBOX_STATES)[number]

/** 合法迁移表；未列出的迁移一律视为非法 */
const TRANSITIONS: Record<SandboxState, readonly SandboxState[]> = {
  idle: ['starting', 'stopped'],
  starting: ['ready', 'stopping', 'failed'],
  ready: ['paused', 'stopping', 'failed'],
  paused: ['ready', 'stopping', 'failed'],
  stopping: ['stopped', 'failed'],
  stopped: [],
  failed: [],
}

export type SandboxStateListener = (state: SandboxState, previous: SandboxState) => void

export class SandboxStateMachine {
  private current: SandboxState = 'idle'
  private listeners = new Set<SandboxStateListener>()

  get state(): SandboxState {
    return this.current
  }

  /** 订阅状态变化，返回取消订阅函数 */
  onChange(listener: SandboxStateListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  can(next: SandboxState): boolean {
    return TRANSITIONS[this.current].includes(next)
  }

  transition(next: SandboxState): void {
    if (!this.can(next)) {
      throw new Error(`非法状态迁移: ${this.current} -> ${next}`)
    }

    const previous = this.current
    this.current = next
    for (const listener of this.listeners) {
      listener(next, previous)
    }
  }
}
