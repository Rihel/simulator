export type Disposer = () => void | Promise<void>
/** 显式可释放对象：Disposable / AsyncDisposable 的最小结构 */
export type DisposableResource = {
  dispose?(): void | Promise<void>
  [Symbol.dispose]?(): void
}
export type ResourceFactory = () =>
  | Disposer
  | DisposableResource
  | void
  | Promise<Disposer | DisposableResource | void>

/** 把各种可释放形态统一成清理函数 */
function toDisposer(resource: unknown): Disposer | undefined {
  if (typeof resource === 'function') {
    return resource as Disposer
  }
  if (resource === null || typeof resource !== 'object') {
    return undefined
  }

  const disposable = resource as {
    dispose?: Disposer
    [Symbol.dispose]?: () => void
  }

  if (typeof disposable[Symbol.dispose] === 'function') {
    return () => disposable[Symbol.dispose]!()
  }
  if (typeof disposable.dispose === 'function') {
    return () => disposable.dispose!()
  }
  return undefined
}

/**
 * 资源追踪：track 执行资源工厂并记录其返回的清理函数，dispose 逆序释放。
 * 获取资源过程中抛错时，先释放已追踪的资源再把原始异常抛出去；
 * 释放过程中单个清理失败也不会阻断其余资源。
 */
export class ResourceTracker {
  private disposers: Disposer[] = []

  async track(factory: ResourceFactory) {
    try {
      const resource = await factory()
      const dispose = toDisposer(resource)
      if (dispose) {
        this.disposers.push(dispose)
      }
    } catch (error) {
      try {
        await this.dispose()
      } catch {
        // 清理阶段的异常不能掩盖获取资源时的原始异常
      }
      throw error
    }
  }

  async dispose() {
    const errors: unknown[] = []
    for (const dispose of this.disposers.reverse()) {
      try {
        await dispose()
      } catch (error) {
        errors.push(error)
      }
    }
    this.disposers = []

    if (errors.length > 0) {
      throw new AggregateError(errors, 'ResourceTracker dispose failed')
    }
  }
}
