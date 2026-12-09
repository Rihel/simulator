import { parseJsonEnv } from '../common/utils.js'
import type { SandboxProxy } from './sandbox-proxy.js'

/**
 * 解析 SANDBOX_MODULES（{ "包名": "/abs/mock.js" }）并注册到 SandboxProxy。
 * Sandbox 在 spawn 子进程时通过环境变量传进来。
 */
export function registerModulesFromEnv(
  sandboxProxy: SandboxProxy,
  env: NodeJS.ProcessEnv = process.env,
) {
  const modules = parseJsonEnv<Record<string, string>>(
    env,
    'SANDBOX_MODULES',
    {},
  )
  for (const [name, mockFile] of Object.entries(modules)) {
    sandboxProxy.module(name, mockFile)
  }
}
