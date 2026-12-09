import { resolveGlobalOwner } from '../common/global-path.js'
import type { Disposer } from '../common/resource-tracker.js'
import { defineValue, isObject } from '../common/utils.js'

export type MethodHook = (original: Function, ...args: any[]) => any

export type ProxyHooks = {
  construct?: (target: any, args: any[], newTarget: any) => object
  apply?: (target: any, thisArg: any, args: any[]) => any
  staticMethods?: Record<string, MethodHook>
  instancesMethods?: Record<string, MethodHook>
}

/** 包装 prototype 上的方法，返回还原函数 */
function patchInstanceMethods(
  target: any,
  hooks: Record<string, MethodHook> = {},
): Disposer[] {
  const restores: Disposer[] = []

  for (const [name, hook] of Object.entries(hooks)) {
    const original = target.prototype?.[name]
    if (typeof original !== 'function') {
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
function patchStaticMethods(
  target: any,
  hooks: Record<string, MethodHook> = {},
): Disposer[] {
  const restores: Disposer[] = []

  for (const [name, hook] of Object.entries(hooks)) {
    const original = target[name]
    if (typeof original !== 'function') {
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
function replaceGlobalValue(
  targetPath: string[],
  target: any,
  proxy: any,
): Disposer {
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
