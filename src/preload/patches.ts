import { parseJsonEnv } from '../common/utils.js'
import type { SandboxProxy } from './sandbox-proxy.js'

/**
 * 解析 SANDBOX_PATCHES（字符串数组）并注册到 SandboxProxy。
 * 补丁模块的加载时机由 SandboxProxy.install() 统一控制。
 */
export function registerPatchesFromEnv(
  sandboxProxy: SandboxProxy,
  env: NodeJS.ProcessEnv = process.env,
) {
  const patches = parseJsonEnv<string[]>(env, 'SANDBOX_PATCHES', [])
  for (const patchFile of patches) {
    sandboxProxy.patch(patchFile)
  }
}
