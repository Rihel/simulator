import type { ChildProcess } from 'node:child_process'
import { execa, type Options } from 'execa'
import type { MessagePayload } from '../protocol.js'

/**
 * execa 子进程的最小适配层：只暴露 sandbox 用到的能力，
 * 避免 execa 的 Options 泛型把 stdio/ipc 的具体类型泄漏到调用方。
 */
export type ExecChild = {
  readonly nodeChildProcess: ChildProcess | undefined
  sendMessage(message: MessagePayload): Promise<void>
  getEachMessage(): AsyncIterableIterator<unknown>
  kill(signal?: NodeJS.Signals | number): boolean
  /** 等子进程真正退出；退出码/信号不向上抛 */
  waitForExit(): Promise<void>
}

export function spawnExecChild(file: string, args: readonly string[], options: Options): ExecChild {
  const child = execa(file, args, options)

  return {
    nodeChildProcess: child.nodeChildProcess,
    sendMessage: (message) => (child as any).sendMessage(message),
    getEachMessage: () => (child as any).getEachMessage() as AsyncIterableIterator<unknown>,
    kill: (signal) => child.kill(signal),
    waitForExit: () =>
      child.then(
        () => undefined,
        () => undefined,
      ),
  }
}
