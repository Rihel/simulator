import { readClock, registerDateClock, setClock } from './clock.js'
import { registerModulesFromEnv } from './modules.js'
import { registerPatchesFromEnv } from './patches.js'
import { SandboxProxy } from './sandbox-proxy.js'
import { registerTimers } from './timers.js'

const sandboxProxy = new SandboxProxy()
const clock = readClock(process.env)
setClock(clock)

await registerDateClock(sandboxProxy, clock)
await registerTimers(sandboxProxy, clock)
registerModulesFromEnv(sandboxProxy, process.env)
registerPatchesFromEnv(sandboxProxy, process.env)

// install 会依次安装模块劫持和补丁模块，全部在 worker 入口之前完成
await sandboxProxy.install()
