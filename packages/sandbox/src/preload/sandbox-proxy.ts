import { findGlobalKey, getGlobalValue, resolveGlobalOwner } from '../common/global-path.js'
import { ResourceTracker, type Disposer } from '../common/resource-tracker.js'
import { defineValue, isFunction, isObject, toFileUrl } from '@repo/shared'
import { ModuleHijack } from './module-hijack.js'

export type MethodHook = (original: Function, ...args: any[]) => any

export type ProxyHooks = {
  construct?: (target: any, args: any[], newTarget: any) => object
  apply?: (target: any, thisArg: any, args: any[]) => any
  staticMethods?: Record<string, MethodHook>
  instancesMethods?: Record<string, MethodHook>
}

/** 包装 prototype 上的方法，返回还原函数 */
function patchInstanceMethods(target: any, hooks: Record<string, MethodHook> = {}): Disposer[] {
  const restores: Disposer[] = []

  for (const [name, hook] of Object.entries(hooks)) {
    const original = target.prototype?.[name]
    if (!isFunction(original)) {
      continue
    }

    target.prototype[name] = function (this: any, ...args: any[]) {
      return hook(original.bind(this), ...args)
    }
    restores.push(() => {
      target.prototype[name] = original
    })
  }

  return restores
}

/** 包装构造函数自身的静态方法，返回还原函数 */
function patchStaticMethods(target: any, hooks: Record<string, MethodHook> = {}): Disposer[] {
  const restores: Disposer[] = []

  for (const [name, hook] of Object.entries(hooks)) {
    const original = target[name]
    if (!isFunction(original)) {
      continue
    }

    target[name] = function (this: any, ...args: any[]) {
      return hook(original.bind(this), ...args)
    }
    restores.push(() => {
      target[name] = original
    })
  }

  return restores
}

/** 拦截 construct / apply 的代理对象 */
function createProxy(target: any, hooks: ProxyHooks) {
  const constructHook = hooks.construct
  const applyHook = hooks.apply

  return new Proxy(target, {
    construct(t, args, newTarget) {
      const result = constructHook?.(t, args, newTarget)
      if (isObject(result)) {
        return result
      }
      return Reflect.construct(t, args, newTarget)
    },
    apply(t, thisArg, args) {
      if (applyHook) {
        return applyHook(t, thisArg, args)
      }
      return Reflect.apply(t, thisArg, args)
    },
  })
}

/** 把全局绑定替换成代理，返回还原函数 */
function replaceGlobalValue(targetPath: string[], target: any, proxy: any): Disposer {
  const resolved = resolveGlobalOwner(targetPath)
  if (!resolved) {
    throw new Error(`[SandboxProxy] 找不到全局属性 ${targetPath.join('.')}`)
  }

  const { owner, key } = resolved
  const descriptor = Object.getOwnPropertyDescriptor(owner, key)

  defineValue(owner, key, proxy, {
    enumerable: descriptor?.enumerable ?? true,
  })

  return () => {
    defineValue(owner, key, target, {
      enumerable: descriptor?.enumerable ?? true,
    })
  }
}

/** 让 new Xxx().constructor 指向代理，返回还原函数 */
function syncConstructor(target: any, proxy: any): Disposer | undefined {
  const prototype = target?.prototype
  if (!prototype || prototype.constructor !== target) {
    return undefined
  }

  defineValue(prototype, 'constructor', proxy)
  return () => {
    defineValue(prototype, 'constructor', target)
  }
}

/**
 * 应用一个全局代理：实例方法 → 静态方法 → construct/apply 拦截 → 替换全局绑定。
 * 返回统一还原函数。
 */
export function applyGlobalProxy(
  target: any,
  targetPath: string[],
  hooks: ProxyHooks = {},
): Disposer {
  const restores: Disposer[] = [
    ...patchInstanceMethods(target, hooks.instancesMethods),
    ...patchStaticMethods(target, hooks.staticMethods),
  ]

  const proxy = createProxy(target, hooks)
  restores.push(replaceGlobalValue(targetPath, target, proxy))

  const restoreConstructor = syncConstructor(target, proxy)
  if (restoreConstructor) {
    restores.push(restoreConstructor)
  }

  return () => {
    for (const restore of restores.reverse()) {
      restore()
    }
  }
}

export class SandboxProxy {
  static instance: SandboxProxy | null = null
  /** 记录所有安装动作的清理函数，uninstall 时逆序释放 */
  private resources = new ResourceTracker()
  private moduleHijack = new ModuleHijack()
  private patchUrls = new Set<string>()
  private installed = false
  constructor() {
    if (SandboxProxy.instance) {
      return SandboxProxy.instance
    }
    SandboxProxy.instance = this
  }
  private getTargetName(target: any) {
    if (typeof target === 'function') {
      return target.name || 'anonymous function'
    }
    if (typeof target === 'object') {
      return target.constructor.name || 'anonymous object'
    }
    return String(target)
  }
  /** 把 proxy() 的入参解析成 { target, path }，支持字符串路径和显式路径 */
  private resolveTarget(target: any, globalPath?: string) {
    let targetPath: string[]
    let resolved = target

    if (typeof target === 'string') {
      targetPath = target.split('.')
      resolved = getGlobalValue(targetPath)
    } else if (globalPath) {
      targetPath = globalPath.split('.')
    } else {
      const key = findGlobalKey(target)
      if (!key) {
        throw new Error(
          `[SandboxProxy] 找不到 ${this.getTargetName(target)} 对应的全局属性；嵌套全局请显式传路径，比如 proxy('Math.random', ...)`,
        )
      }
      targetPath = [key]
    }

    return { target: resolved, path: targetPath }
  }
  /**
   * 注册一个要代理的目标。
   * - proxy(Date, {...})
   * - proxy('Math.random', {...})
   * - proxy(Math.random, {...}, 'Math.random')
   */
  async proxy(target: any, proxyOptions: ProxyHooks = {}, globalPath?: string) {
    const resolved = this.resolveTarget(target, globalPath)

    await this.resources.track(() => applyGlobalProxy(resolved.target, resolved.path, proxyOptions))
  }

  /**
   * 劫持 npm 模块：name 是包名，mockFile 是替代模块的路径。
   * mock 模块里用 `import original from 'sandbox:original:<包名>'` 拿原模块。
   */
  module(name: string, mockFile: string) {
    this.moduleHijack.add(name, mockFile)
  }

  /**
   * 注册补丁模块：install() 时在 worker 启动前动态 import。
   * 补丁模块里直接 import 目标库改原型/方法即可
   * （模块缓存保证 worker 之后拿到同一个被改过的实例）。
   */
  patch(patchFile: string) {
    this.patchUrls.add(toFileUrl(patchFile))
  }

  /** 安装剩余的异步资源：模块劫持 hooks + 补丁模块（worker 入口之前） */
  async install() {
    if (this.installed) return

    await this.resources.track(() => {
      this.moduleHijack.install()
      return () => this.moduleHijack.disable()
    })

    for (const patchUrl of this.patchUrls) {
      await this.resources.track(() => import(patchUrl))
    }

    this.installed = true
  }

  async uninstall() {
    await this.resources.dispose()
    this.installed = false
  }
}
