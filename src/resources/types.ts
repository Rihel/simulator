export type SandboxResourceContext = {
  /** 沙箱名，资源可以用它做隔离或命名 */
  sandboxName: string
}

export type SandboxResourceStartResult = {
  /** 注入子进程的环境变量 */
  env?: Record<string, string>
}

/**
 * 沙箱资源：数据库、Redis、队列等需要在启动前获取、关闭时释放的东西。
 * start 返回的 env 会合并进子进程的环境变量，子进程直接读取即可。
 */
export interface SandboxResource {
  readonly name: string
  start(
    context: SandboxResourceContext,
  ):
    | Promise<SandboxResourceStartResult | void>
    | SandboxResourceStartResult
    | void
  stop(): Promise<void> | void
}
