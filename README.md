# simulator

可定制的 Node.js 沙盒运行时：把一份普通应用放进 worker 子进程，在入口执行之前替换时间、定时器、npm 模块和第三方库行为；应用代码保持原样，不读沙箱配置。

仓库是 pnpm workspace：`packages/*` 用 `@repo` scope，`apps/*` 用 `@app` scope。

- `packages/sandbox`（`@repo/sandbox`）：沙盒核心。
- `packages/shared`（`@repo/shared`）：共享基础工具（断言、sleep、JSON/env、defineProperty、file URL），精简自 billy-cli 的同名包。
- `apps/app`（`@app/app`）：业务系统（被仿真对象，跑在沙箱里）。
- `apps/simulator`（`@app/simulator`）：实验仿真系统宿主，管理实验定义与运行记录（TypeORM 持久化），启动沙箱运行业务系统。

## 快速开始

```bash
pnpm install
pnpm dev         # 构建后启动 simulator（HTTP 宿主，连 MySQL）
# 或
pnpm build && pnpm start
```

启动后通过接口跑实验：

```bash
curl -X POST localhost:3000/experiments -H 'Content-Type: application/json' \
  -d '{"name":"派单实验","description":"","durationSeconds":5,"speed":4}'
curl -X POST localhost:3000/experiments/<实验id>/run   # 启动沙箱跑业务系统，返回耗时
curl localhost:3000/experiments/<实验id>/runs          # 查运行记录
```

一次 run 会在沙箱里跑业务系统（4 倍速、虚拟起点 2024-01-01），tick 日志时间是虚拟时间、`dayjs` 带 `[mocked]` 后缀。

## 工作原理

`Sandbox` 用 Node 的 `--import` 在 worker 入口之前加载 preload：

```text
Sandbox.run()
  -> spawn node --import preload/index.mjs worker.js
       -> preload: 替换 Date / setTimeout / setInterval
                   注册 npm 模块 mock
                   注册补丁模块
                   install() 安装模块解析钩子、import 补丁
                        -> 此时才执行 worker 入口
```

应用入口只需要把应用工厂交给 `runWorker`：

```ts
// apps/simulator/src/worker.ts
import { runWorker } from '@repo/sandbox'
import { createApp } from './app/main.js'

await runWorker(({ name }) => createApp({ name }))
```

启动方给沙箱传入口和定制项：

```ts
const sandbox = new Sandbox({
  name: 'demo',
  entry: '/abs/path/to/worker.js',        // 子进程入口
  clock: { speed: 4, startTime: Date.parse('2024-01-01T00:00:00Z') },
  modules: { dayjs: '/abs/path/to/mocks/dayjs.js' },
  // patches: ['/abs/path/to/patch.js'],
})

await sandbox.run()
await sandbox.close()
```

| 选项 | 作用 |
| --- | --- |
| `entry` | worker 入口文件，沙箱先加载 preload 再执行它 |
| `clock` | 虚拟时间倍速与起点，同时缩放 `setTimeout` / `setInterval` |
| `modules` | npm 模块劫持：包名 → mock 文件；mock 里用 `sandbox:original:<包名>` 拿原模块 |
| `patches` | 补丁文件，在 worker 入口前动态 import，直接改第三方库原型/方法 |
| `cwd` | 子进程工作目录，默认继承父进程 |

状态机：`idle → starting → ready → stopping → stopped`，启动失败进入 `failed`；可通过 `on('state:change', handler)` 订阅。

## 结构

```
apps/
  app/                   # 业务系统（被仿真对象，纯业务）
    src/
      index.ts           # 公共入口：导出 createApp
      app/               # NestJS 应用（app.module / main / tick）
    tsconfig.json

  simulator/             # 实验仿真系统宿主
    src/
      main.ts            # HTTP 启动 + TypeORM 连 MySQL
      app.module.ts      # TypeOrmModule.forRoot
      experiment/        # 实验定义 / 实验 Run 实体（持久化）
      simulate.ts        # 启动沙箱跑业务系统
      worker.ts          # worker 入口：引入 @app/app，交给 runWorker
      mocks/dayjs.ts     # 模块劫持示例
      sandbox-modules.d.ts
    tsconfig.json

packages/
  shared/
    src/
      index.ts           # 公共入口
      utils/             # is / async / json / object / path
    test/

  sandbox/
    src/
      index.ts           # 公共入口：Sandbox / runWorker / 类型
      sandbox.ts         # 生命周期：spawn worker、状态机、IPC
      harness.ts         # worker 侧引导：ready / 控制消息 / 退出
      protocol.ts        # IPC 消息协议
      sandbox-state.ts   # 状态机
      preload/
        index.ts         # 按固定顺序安装所有劫持
        sandbox-proxy.ts # 全局代理安装与还原、模块注册、补丁注册
        module-hijack.ts # node:module registerHooks 解析重定向
        clock.ts         # 假 Date
        timers.ts        # setTimeout/setInterval 倍速
        modules.ts       # SANDBOX_MODULES 解析
        patches.ts       # SANDBOX_PATCHES 解析
      common/            # 子进程适配、全局路径解析、清理账本
    test/                # vitest
```

## 命令

```bash
pnpm dev         # 构建后启动 simulator（HTTP 宿主）
pnpm start       # 构建后运行 simulator dist 产物
pnpm build       # turbo 构建 packages/* 与 apps/*
pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # oxlint
pnpm fmt         # oxfmt
pnpm verify      # lint + fmt:check + typecheck + test
```

## 边界

- 所有劫持都发生在 worker 子进程内，沙箱之间互不影响。
- 模块钩子必须在应用 import 之前注册；当前由 `--import preload` 保证。
- `registerHooks` 没有反注册；`uninstall()` 只阻止后续解析继续映射，已加载的模块不会还原。
- 补丁通过 import 修改模块内部状态，不可逆；依赖 worker 进程退出来隔离。
- 全局代理只替换全局绑定；安装前已被闭包捕获的原函数不会受影响。
- mock 要提供应用用到的导出，可以用 `export *` 保留原模块导出再覆盖个别命名导出。
