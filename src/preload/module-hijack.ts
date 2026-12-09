import { registerHooks } from 'node:module'
import { toFileUrl } from '../common/utils.js'

/** 模块劫持里用来引用「原模块」的协议，比如 sandbox:original:dayjs */
const MODULE_ORIGINAL_PREFIX = 'sandbox:original:'

/**
 * npm 模块劫持：把包名重定向到 mock 模块，mock 里通过
 * `import original from 'sandbox:original:<包名>'` 拿原模块。
 */
export class ModuleHijack {
  /** npm 包名 -> mock 模块的 file URL */
  private mocks = new Map<string, string>()
  /** npm 包名 -> 原始模块 URL */
  private originals = new Map<string, string>()
  private hooksRegistered = false
  private enabled = false

  add(name: string, mockFile: string) {
    this.mocks.set(name, toFileUrl(mockFile))
  }

  install() {
    if (this.mocks.size === 0) {
      this.enabled = true
      return
    }

    for (const name of this.mocks.keys()) {
      try {
        this.originals.set(name, import.meta.resolve(name))
      } catch {
        console.warn(`[SandboxProxy] 无法解析模块 ${name}，跳过劫持`)
        this.mocks.delete(name)
      }
    }

    if (!this.hooksRegistered) {
      this.hooksRegistered = true
      registerHooks({
        resolve: (specifier, context, nextResolve) => {
          if (this.enabled) {
            if (specifier.startsWith(MODULE_ORIGINAL_PREFIX)) {
              const url = this.originals.get(
                specifier.slice(MODULE_ORIGINAL_PREFIX.length),
              )
              if (url) return { url, shortCircuit: true }
            }
            const mock = this.mocks.get(specifier)
            if (mock) return { url: mock, shortCircuit: true }
          }
          return nextResolve(specifier, context)
        },
      })
    }

    this.enabled = true
  }

  disable() {
    this.enabled = false
  }
}
