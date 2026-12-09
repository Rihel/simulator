# simulator

沙箱化仿真运行时：同一份 NestJS 应用代码，放进不同沙箱后拥有各自的时间流速、虚拟起点、数据库和 Redis 命名空间，彼此隔离。

## 快速开始

```bash
pnpm install
pnpm dev          # tsx 直接跑源码
# 或
pnpm build && pnpm start
```

示例需要本地 `redis-server` 在 `PATH` 中；没有 Redis 时 `pnpm test` 会跳过 Redis 相关用例。

## 隔离性示例

`src/app.ts` 启动两个沙箱，应用源码只有 `src/app/` 一份：

| 沙箱 | 时间倍速 | 虚拟起点 | Redis key 前缀 |
| --- | --- | --- | --- |
| A | 1x | 2024-01-01T00:00:00Z | `sim:A:` |
| B | 4x | 2025-06-01T00:00:00Z | `sim:B:` |

两个沙箱共享同一个 `redis-server`，差异全部通过沙箱配置注入：

- `Sandbox.clock` → `SANDBOX_CLOCK_SPEED` / `SANDBOX_CLOCK_START`，由 preload 代理 `Date` 和定时器。
- `RedisResource({ url, keyPrefix })` → `REDIS_URL` / `REDIS_KEY_PREFIX`，由 preload 通过 `Sandbox.modules` 劫持 `@redis/client`，在 `createClient` 时注入客户端的 `keyPrefix`；`url` 指向共享的 redis，`stop` 不会关闭它。
- `SqliteResource` → 每个沙箱一个临时数据库文件，种子数据写入沙箱名。

应用代码只写裸 key（`last_tick`、`tick_count`），完全不知道前缀的存在；同一份代码在不同沙箱里自然落到不同命名空间。

演示运行约 4 秒后打印验收结果并退出：

```
=== sandbox 隔离性验收 ===
[PASS] 共享 redis 只包含各沙箱前缀的 4 个 key：sim:A:last_tick, sim:A:tick_count, sim:B:last_tick, sim:B:tick_count
[PASS] 两个沙箱使用同一个 redis 进程：redis://127.0.0.1:52199
[PASS] [A] 共享 redis 中 sim:A: 前缀下只有自己的 2 个 key：sim:A:last_tick, sim:A:tick_count
[PASS] [A] 虚拟时钟从 2024-01-01T00:00:00.000Z 起以 0.94x 前进（期望 1x）
[PASS] [B] 虚拟时钟从 2025-06-01T00:00:00.000Z 起以 4.56x 前进（期望 4x）
...
验收通过：20/20
```

验收覆盖：虚拟时钟起点与倍速、共享 Redis 中前缀不串、tick 计数一致、SQLite 数据独立、每个沙箱使用独立的 SQLite 文件、关闭后状态归位。

## 劫持机制

沙箱的目标是让应用代码保持原样：应用里正常 `new Date()`、`setInterval()`、`import ... from '@redis/client'`，沙箱在 worker 进程启动前把这些行为换掉。

### 生效时机：入口之前加载 preload

`Sandbox` 拉起 worker 时用 Node 的 `--import` 在入口之前加载 preload：

```ts
// src/sandbox.ts（简化）
const args = isTypeScript
  ? ['--import', 'tsx', '--import', preloadPath, workerPath]
  : ['--import', preloadPath, workerPath]
```

preload 按固定顺序安装：

```ts
// src/preload/index.ts
const sandboxProxy = new SandboxProxy()
const clock = readClock(process.env)

await registerDateClock(sandboxProxy, clock)        // 立即替换 Date
await registerTimers(sandboxProxy, clock)           // 立即替换 setTimeout/setInterval
registerModulesFromEnv(sandboxProxy, process.env)   // 登记 npm 模块 mock
registerPatchesFromEnv(sandboxProxy, process.env)   // 登记补丁模块
await sandboxProxy.install()                        // 装模块解析钩子 + import 补丁
// 这里之后 worker 入口才执行
```

所以应用代码 `import` 时，模块解析和全局对象已经处于劫持后的状态。

配置全部通过环境变量进入 worker，应用业务代码不读环境变量：

| 环境变量 | 来源 | 消费方 |
| --- | --- | --- |
| `SANDBOX_NAME` | `Sandbox.name` | harness，传给 app 名称 |
| `SANDBOX_CLOCK_SPEED` / `SANDBOX_CLOCK_START` | `Sandbox.clock` | preload 假时钟 |
| `SANDBOX_MODULES` | `Sandbox.modules` | preload 模块劫持 |
| `SANDBOX_PATCHES` | `Sandbox.patches` | preload 补丁加载 |
| `DATABASE_URL` / `REDIS_URL` | `SandboxResource.start()` | harness，传给 app |
| `REDIS_KEY_PREFIX` | `RedisResource` | preload 的 redis mock，app 不感知 |

快速对照：

| 要劫持的东西 | 配置入口 | 实现方式 | 生效时机 |
| --- | --- | --- | --- |
| 全局对象 / 方法 | preload 里调用 `SandboxProxy.proxy()` | 替换 `globalThis` 绑定 + 包装原型/静态方法 | 调用时立即 |
| 假时钟 | `Sandbox.clock` | `proxy(Date, ...)` 的 construct/apply/staticMethods | preload 立即 |
| 定时器倍速 | `Sandbox.clock` | `proxy(setTimeout/setInterval, { apply })` 换算延时 | preload 立即 |
| npm 模块 | `Sandbox.modules` | `node:module.registerHooks` 把包名重定向到 mock | `install()`，入口之前 |
| 第三方库内部行为 | `Sandbox.patches` | 动态 import 补丁模块，改原型/方法 | `install()`，入口之前 |
| 连接信息 / 命名空间 | `SandboxResource.start()` 返回 `env` | 合并进 worker 环境变量 | spawn 之前 |

### 1. 全局对象 / 方法：`SandboxProxy.proxy()`

`proxy()` 是全局劫持的统一入口，支持三种写法：

```ts
await sandboxProxy.proxy(Date, hooks)                 // 顶层全局对象
await sandboxProxy.proxy('Math.random', hooks)        // 字符串路径
await sandboxProxy.proxy(Math.random, hooks, 'Math.random') // 显式路径
```

解析目标时：

- 字符串按 `.` 拆成路径，从 `globalThis` 逐级取值。
- 传函数 / 对象时，扫描 `globalThis` 找到持有它的属性名。
- 嵌套属性必须显式给路径，否则只能找到顶层绑定。

真正安装由 `src/preload/proxy-apply.ts` 完成，顺序是：

1. `instancesMethods`：把 `target.prototype[name]` 换成包装函数，钩子拿到已经 `bind(this)` 的原方法。
2. `staticMethods`：把构造函数自身的静态方法换成包装函数。
3. `new Proxy(target, { construct, apply })`：拦截 `new Xxx()` 和 `Xxx()` 调用。
4. 用 `Object.defineProperty` 把 `globalThis` 上的原绑定替换成这个 Proxy，保留原 descriptor 的 `enumerable`。
5. 同步 `target.prototype.constructor` 指向 Proxy，保证 `instance.constructor` 和全局一致。
6. 返回还原函数，由 `ResourceTracker` 记录；`uninstall()` 时按逆序恢复。

钩子形状：

```ts
type ProxyHooks = {
  construct?(target: any, args: any[], newTarget: any): object
  apply?(target: any, thisArg: any, args: any[]): any
  staticMethods?: Record<string, (original: Function, ...args: any[]) => any>
  instancesMethods?: Record<string, (original: Function, ...args: any[]) => any>
}
```

- `construct`：拦截 `new target(...)`；返回对象则作为构造结果，返回非对象则回落到真实构造。
- `apply`：拦截 `target(...)`；不写则直接 `Reflect.apply`。
- `staticMethods` / `instancesMethods`：按方法名逐个包装，`original` 已经绑定好 `this`。

一个最小例子：

```ts
await sandboxProxy.proxy('Math.random', {
  apply() {
    return 0.42
  },
})
```

注意：劫持替换的是“全局绑定”。在安装之前已经被闭包捕获的原函数（例如 `const realNow = Date.now`）不会自动变成代理——假时钟自己就先用真实 `Date.now` 抓了基准时间，避免递归。

### 2. 假时钟：代理 `Date`

`src/preload/clock.ts` 先从环境变量读倍率和起点，并在安装代理之前抓住真实 `Date.now`：

```ts
const realNow = Date.now.bind(Date)
const epoch = realNow()

const now = () =>
  Math.trunc(clockStart + (realNow() - epoch) * clockSpeed)
```

虚拟时间公式就是：

```text
virtualNow = startTime + (真实经过时间) * speed
```

然后 `SandboxProxy.proxy(Date, ...)` 做三件事：

- `new Date()`：零参数时用 `clock.now()` 构造，得到虚拟时间。
- `new Date(value)`：显式时间参数原样透传，不伪造。
- `Date.now()` / `Date()`：分别走 `clock.now()` 和虚拟时间的字符串。

因此应用里的 `dayjs()`、日志时间、`Date.now()` 都会自动落在配置的起点和流速上。`speed = 0` 时时间冻结在起点。

### 3. 定时器倍速：代理 `setTimeout` / `setInterval`

`src/preload/timers.ts` 通过 `apply` 钩子改写定时器参数：

```ts
const scaleArgs = (target, thisArg, args) => {
  const [callback, delay = 0, ...rest] = args
  return Reflect.apply(target, thisArg, [
    callback,
    toRealDelay(Number(delay), clock.speed),
    ...rest,
  ])
}
```

`toRealDelay` 的规则：

```text
delay 非有限或 <= 0        -> 0
speed <= 0（时钟冻结）     -> 2^31 - 1（约 24.8 天，仿真期间不会触发）
其他                       -> round(delay / speed)
```

所以应用写 `setInterval(fn, 1000)`：

- 1x 沙箱真实每 1000ms 触发一次；
- 4x 沙箱真实每 250ms 触发一次；
- 应用看到的虚拟时间每秒前进 1 秒。

`clearTimeout` / `clearInterval` 不需要改，返回的仍是原定时器 ID；额外的回调参数也会原样透传。延时是在创建时换算的，运行中修改倍率不会重算已经创建的定时器（当前 `Sandbox.clock` 是启动时固定的）。

### 4. npm 模块劫持：`Sandbox.modules`

这是 redis key 前缀“非浸入式”注入的关键。调用方只配置：

```ts
new Sandbox({
  name: 'A',
  modules: {
    '@redis/client': '/abs/path/to/redis-client-mock.js',
  },
})
```

完整链路：

```text
Sandbox.createEnv()
  -> SANDBOX_MODULES = { "@redis/client": "<abs mock path>" }
       -> preload registerModulesFromEnv()
            -> SandboxProxy.module(name, mockFile)
                 -> ModuleHijack.add() 只登记，不加载
                      -> SandboxProxy.install()
                           -> import.meta.resolve("@redis/client") 记录原模块 URL
                           -> registerHooks({ resolve })
                                -> worker 之后 import "@redis/client"
                                     -> resolve 返回 mock URL（shortCircuit）
                                          -> mock 里 import "sandbox:original:@redis/client" 拿原模块
```

解析钩子的核心逻辑（`src/preload/module-hijack.ts`）：

```ts
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!enabled) return nextResolve(specifier, context)

    if (specifier.startsWith('sandbox:original:')) {
      const url = originals.get(specifier.slice('sandbox:original:'.length))
      if (url) return { url, shortCircuit: true }
    }

    const mock = mocks.get(specifier)
    if (mock) return { url: mock, shortCircuit: true }

    return nextResolve(specifier, context)
  },
})
```

mock 模块的写法：

```ts
import * as original from 'sandbox:original:@redis/client'

// 保留原模块的全部导出，只覆盖需要改的那个
export * from 'sandbox:original:@redis/client'

export function createClient(options: any = {}) {
  const prefix = process.env.REDIS_KEY_PREFIX
  if (!prefix) return original.createClient(options)

  const appPrefix =
    typeof options.keyPrefix === 'string' ? options.keyPrefix : ''

  return original.createClient({
    ...options,
    keyPrefix: `${prefix}${appPrefix}`,
  })
}
```

这样应用里的 `import { createClient } from '@redis/client'` 拿到的就是 mock；应用代码、Nest 模块、DI 配置都不需要知道前缀。`export *` 负责保留其他导出，本地同名导出会覆盖星号导出。

`Sandbox.modules` 的值会在父进程里被 `path.resolve`，相对路径按父进程 cwd 解析；tsx 和 dist 模式要用对应扩展名的 mock 文件。示例 [src/app.ts](src/app.ts) 用 `import.meta.url` 在 `.ts` / `.js` 之间自动选择。

### 5. 补丁模块：`Sandbox.patches`

有些库不方便替换整个模块入口，只能改它的原型或内部方法。这时用补丁：

```ts
new Sandbox({
  name: 'A',
  patches: ['/abs/path/to/patch.js'],
})
```

链路是：

```text
Sandbox.createEnv()
  -> SANDBOX_PATCHES = ["<abs patch path>"]
       -> preload registerPatchesFromEnv()
            -> SandboxProxy.patch() 只登记
                 -> install() 依次 import(patchUrl)
                      -> 补丁模块修改目标库的原型 / 方法
```

补丁模块直接操作目标库即可：

```ts
import dayjs from 'dayjs'

const originalFormat = dayjs.prototype.format
dayjs.prototype.format = function (...args) {
  return `${originalFormat.apply(this, args)} [patched]`
}
```

因为 `install()` 在 worker 入口之前完成，且 ESM 有模块缓存，worker 之后 import 同一个库拿到的是已经被改过的实例。

`patches` 的值也会被 `path.resolve`，相对路径按父进程 cwd 解析。补丁在模块钩子之后加载，因此如果补丁 import 了被 mock 的包，拿到的是 mock 版本。

模块劫持和补丁的区别：

- **模块劫持**：替换 import 的目标，应用拿到一个包装后的模块；适合注入配置、包装导出、整体改行为。
- **补丁**：不替换模块，只改模块内部对象 / 原型；适合第三方库已经把对象暴露出来、或模块命名空间不可写的情况。

补丁在 `install()` 里动态 import，模块缓存是进程级的，`SandboxProxy.uninstall()` 不会撤销补丁；worker 进程退出后自然消失。

### 6. 资源 env：连接信息和命名空间的下发通道

`SandboxResource.start(context)` 可以返回 `{ env }`，`Sandbox.startResources()` 会把它合并进 worker 环境变量，然后再 spawn：

```ts
interface SandboxResource {
  start(context: { sandboxName: string }):
    | { env?: Record<string, string> }
    | Promise<{ env?: Record<string, string> } | void>
    | void
  stop(): Promise<void> | void
}
```

内置资源就是这样工作的：

- `SqliteResource` → `DATABASE_URL`，每个沙箱独立临时库。
- `RedisResource` → `REDIS_URL`，以及本沙箱的 `REDIS_KEY_PREFIX`。
- `RedisResource({ url })` → 复用共享 redis，只注入连接和前缀；`stop` 不关闭外部实例。

资源在 spawn 之前按顺序启动，关闭时由 `ResourceTracker` 逆序释放；启动失败会先回滚已启动资源，再抛原始错误。

### 7. 非浸入式 redis 前缀示例

把上面的机制串起来：

```text
RedisResource({ url: sharedRedisUrl, keyPrefix: 'sim:A:' })
  -> 注入 REDIS_URL / REDIS_KEY_PREFIX
       -> preload 劫持 @redis/client
            -> createClient() 自动带上 keyPrefix
                 -> app 只写 last_tick / tick_count
                      -> 实际 key 变成 sim:A:last_tick / sim:A:tick_count
```

`src/app/` 里没有任何 `prefix` 相关代码，`RedisService` 只写裸 key；A/B 共享同一个 redis-server，靠注入的前缀隔离。验收结果见上一节。

### 8. 边界和注意事项

- **进程级隔离**：所有劫持都发生在 worker 子进程内，沙箱之间不共享；主进程和 `Sandbox` 本身不受影响。
- **必须早于入口**：模块钩子必须在应用 import 之前注册；当前通过 `--import preload` + `await install()` 保证。
- **模块钩子不能卸载**：Node 的 `registerHooks` 没有反注册；对模块劫持来说，`uninstall()` 只是把 `enabled` 置为 false，阻止后续解析继续映射，已经加载的模块实例不会还原。
- **补丁不可逆**：补丁通过动态 `import` 修改模块内部状态，没有清理函数；依赖 worker 进程退出来隔离。
- **mock 要完整导出**：应用用到的每个导出都要由 mock 提供；用 `export *` 保留原导出，再覆盖需要改的命名导出。
- **模块名要精确匹配**：`mocks` 的 key 是 import 的 specifier；子路径（如 `pkg/sub`）需要单独登记。
- **闭包捕获**：全局代理只替换全局绑定；安装前已被闭包捕获的原函数不会受影响。
- **嵌套全局需要显式路径**：`proxy(fn)` 只能扫描顶层 `globalThis`；`Math.random` 这类要传字符串路径或第三参数。
- **定时器换算在创建时**：`setInterval(fn, 1000)` 的倍率在调用时换算；运行中改 `clock.speed` 不会重算已有定时器。
- **ESM / CJS 路径**：本项目 worker 是 ESM，示例主路径是 `import` 解析；Node 26 的 `registerHooks` 对 CJS `require` 也生效，但 mock 仍要按目标模块的导出形态编写（CJS 用 `module.exports` / `require`）。
- **Node 版本**：模块劫持依赖 `node:module` 的 `registerHooks`，需要较新的 Node；当前开发环境为 Node 26。
- **`SandboxProxy` 是进程单例**：同一 worker 进程里重复 `new` 会复用同一实例，避免重复安装钩子；preload 只创建一次。

### 9. 新增一种劫持

- **全局对象 / 方法**：在 `src/preload/` 新增安装函数，调用 `sandboxProxy.proxy(...)`；可还原的清理函数由 `ResourceTracker` 自动管理。
- **npm 模块**：在 `src/mocks/` 写 mock，使用 `sandbox:original:<包名>` 引用原模块；在 `src/sandbox-modules.d.ts` 补类型声明；调用方在 `Sandbox.modules` 里登记包名和 mock 路径。
- **第三方库内部行为**：写一个普通模块，直接 import 目标库修改原型 / 方法；调用方在 `Sandbox.patches` 里登记文件路径。

## 结构

```
src/
  app.ts            # 隔离性示例 + 验收
  sandbox.ts        # 沙箱生命周期：资源、worker、状态机
  harness.ts        # worker 侧与主线程的 IPC / 环境变量边界
  app/              # 应用代码（NestJS，不读环境变量）
  preload/
    index.ts        # 按固定顺序安装所有劫持
    sandbox-proxy.ts # 全局代理 / 模块 / 补丁的统一入口
    proxy-apply.ts  # Proxy + prototype/static 方法包装
    module-hijack.ts # node:module registerHooks 解析重定向
    clock.ts        # 假 Date
    timers.ts       # setTimeout/setInterval 倍速
    modules.ts      # SANDBOX_MODULES 解析
    patches.ts      # SANDBOX_PATCHES 解析
  mocks/            # 被劫持模块的替身（如注入 redis 前缀）
  resources/        # SQLite / Redis 资源
```

## 命令

```bash
pnpm dev       # tsx 运行示例
pnpm build     # tsc 编译到 dist/
pnpm start     # 运行编译产物
pnpm test      # vitest
```
