import { findGlobalKey, getGlobalValue } from '../common/global-path.js'
import { ResourceTracker } from '../common/resource-tracker.js'
import { toFileUrl } from '../common/utils.js'
import { ModuleHijack } from './module-hijack.js'
import { applyGlobalProxy, type ProxyHooks } from './proxy-apply.js'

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
  async proxy(
    target: any,
    proxyOptions: ProxyHooks = {},
    globalPath?: string,
  ) {
    const resolved = this.resolveTarget(target, globalPath)

    await this.resources.track(() =>
      applyGlobalProxy(resolved.target, resolved.path, proxyOptions),
    )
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
