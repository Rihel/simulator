# simulator

实验仿真系统。把一份普通 NestJS 业务应用放进沙箱子进程运行：业务里的时间走仿真时钟（可设倍速、可暂停恢复），进程和中间件连接走真实时间。业务代码不改一行。

仓库是 pnpm workspace，`packages/*` 用 `@repo` scope，`apps/*` 用 `@app` scope。

- `packages/sandbox`（`@repo/sandbox`）：沙盒运行时，管仿真时钟和虚拟定时器，也管模块劫持和子进程生命周期。
- `packages/shared`（`@repo/shared`）：基础工具，精简自 billy-cli。
- `apps/app`（`@app/app`）：业务系统，被仿真对象。只导出 `createApp`，不知道沙箱的存在。
- `apps/simulator`（`@app/simulator`）：宿主。管理实验定义和运行记录（TypeORM + MySQL），通过 HTTP 触发运行。

## 时间模型

沙箱里有两套时间，互不干扰。

仿真时间是业务读到的 `Date.now()`：

```
now = startTime + (真实经过时长) × speed
```

倍速在实验定义时确定，之后不变。暂停时冻结，恢复后从暂停点继续。

真实时间是 `performance.now()` 以及中间件用到的时间，比如 HTTP 超时、Kafka 心跳和 Redis TTL。`performance.now()` 不劫持。preload 在劫持前抓一份真实 `Date` 和定时器存起来，留给连接层用。

虚拟定时器由调度器统一管理：`setTimeout` / `setInterval` 记虚拟 deadline，用单个真实闹钟唤醒。暂停只停闹钟，真实定时器照常走。

## 快速开始

依赖本地 MySQL（默认 `127.0.0.1:3306`，库 `simulator`，账号 `root`，密码 `mysql123`；可用 `DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASSWORD`、`DB_NAME` 覆盖）。

```bash
pnpm install
pnpm dev
```

`pnpm dev` 会构建再启动 simulator，监听 `3000`。然后：

```bash
# 建实验定义：5 秒仿真时长、4 倍速
curl -X POST localhost:3000/experiments -H 'Content-Type: application/json' \
  -d '{"name":"派单实验","description":"","durationSeconds":5,"speed":4}'

# 触发一次运行，异步执行，立即返回 pending
curl -X POST localhost:3000/experiments/<实验id>/run

# 查运行状态与进度
curl localhost:3000/runs/<runId>
```

一次运行会启动沙箱跑业务系统，真实耗时约 `durationSeconds / speed` 秒。日志里的 tick 时间是仿真时间，`dayjs` 输出带 `[mocked]` 后缀（被模块劫持替换）。

## 实验模型

`ExperimentDefinition` 存一次实验的静态配置：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `name` | varchar | 名称 |
| `description` | text | 描述 |
| `durationSeconds` | int | 仿真时长（秒） |
| `speed` | int | 倍速，正整数，定义后不可改 |

`ExperimentRun` 存一次运行：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `experimentId` | varchar | 所属实验 |
| `status` | varchar | `pending / running / paused / completed / failed` |
| `progress` | int | 进度 0–100 |
| `elapsedSeconds` | int | 实际耗时（秒） |

HTTP 接口：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/experiments` | 建实验定义 |
| GET | `/experiments` | 列出定义 |
| POST | `/experiments/:id/run` | 触发一次运行，立即返回 |
| GET | `/experiments/:id/runs` | 列出该实验的运行 |
| GET | `/runs` | 列出所有运行 |
| GET | `/runs/:id` | 查单次运行状态与进度 |
| POST | `/runs/:id/pause` | 暂停，冻结仿真时钟与虚拟定时器 |
| POST | `/runs/:id/resume` | 恢复，从暂停点继续 |

## Sandbox 用法

业务应用入口只把应用工厂交给 `runWorker`：

```ts
// apps/simulator/src/worker.ts
import { runWorker } from '@repo/sandbox'
import { createApp } from '@app/app'

await runWorker(({ name }) => createApp({ name }))
```

宿主创建 Sandbox，传入口和定制项：

```ts
const sandbox = new Sandbox({
  name: 'demo',
  entry: '/abs/path/to/worker.js',
  clock: { speed: 4, startTime: Date.parse('2024-01-01T00:00:00Z') },
  modules: { dayjs: '/abs/path/to/mocks/dayjs.js' },
})

await sandbox.run()
await sandbox.close()
```

选项：

| 选项 | 作用 |
| --- | --- |
| `entry` | worker 入口文件，沙箱先加载 preload 再执行它 |
| `clock` | 仿真时间倍速与起点 |
| `modules` | npm 模块劫持，包名 → mock 文件；mock 里用 `sandbox:original:<包名>` 拿原模块 |
| `patches` | 补丁文件，worker 入口前 import，直接改第三方库原型 |
| `cwd` | 子进程工作目录，默认继承父进程 |
| `readyTimeoutMs` | 等 worker ready 的超时，默认 10000ms |

Sandbox 继承 `EventEmitter`。状态变化发 `state:change`：

```ts
sandbox.on('state:change', (state, previous) => console.log(state))
```

状态机：

```
idle → starting → ready ⇄ paused → stopping → stopped
                 ↘ failed
```

启动失败、worker 在 `ready` 或 `paused` 状态崩溃时进入 `failed`。`pause()` / `resume()` 只冻仿真时钟和虚拟定时器，真实时间照走。

## 结构

```
apps/
  app/
    src/
      index.ts             # 导出 createApp / AppOptions
      app/                 # NestJS 应用：app.module、main、tick
  simulator/
    src/
      main.ts              # HTTP 启动 + TypeORM 连 MySQL
      app.module.ts        # TypeOrmModule.forRoot + 模块装配
      experiment/          # 实验定义 / 运行实体、服务、控制器
      worker.ts            # worker 入口：createApp 交给 runWorker
      mocks/dayjs.ts       # 模块劫持示例
      sandbox-modules.d.ts # sandbox:original:* 类型声明

packages/
  shared/
    src/index.ts           # 公共入口
    src/utils/             # is / async / json / object / path

  sandbox/
    src/
      index.ts             # 公共入口：Sandbox / runWorker / 类型
      sandbox.ts           # 生命周期：spawn worker、状态机、IPC、pause/resume
      harness.ts           # worker 侧引导：ready / 控制消息 / 退出
      protocol.ts          # IPC 消息协议
      sandbox-state.ts     # 状态机
      preload/
        index.ts           # 按顺序装所有劫持
        clock.ts           # 仿真时钟
        scheduler.ts       # 虚拟 deadline 调度器
        timers.ts          # setTimeout/setInterval 重定向到调度器
        sandbox-proxy.ts   # 全局代理与还原、模块/补丁注册
        module-hijack.ts   # node:module registerHooks 解析重定向
        modules.ts         # SANDBOX_MODULES 解析
        patches.ts         # SANDBOX_PATCHES 解析
      common/              # 子进程适配、全局路径、资源账本
```

## 命令

```bash
pnpm dev         # 构建后启动 simulator
pnpm start       # 构建后运行 simulator 产物
pnpm build       # turbo 构建 packages/* 与 apps/*
pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # oxlint
pnpm fmt         # oxfmt
pnpm verify      # lint + fmt:check + typecheck + test
```

## 边界

- 劫持都发生在 worker 子进程内，沙箱之间互不影响。
- 模块钩子必须在应用 import 之前注册，由 `--import preload` 保证。
- `registerHooks` 没有反注册。`uninstall()` 只阻止后续解析继续映射，已加载的模块不还原。
- 补丁通过 import 改模块内部状态，不可逆，靠 worker 退出隔离。
- 全局代理只替换全局绑定，安装前已被闭包捕获的原函数不受影响。
- 虚拟定时器只覆盖全局 `setTimeout` / `setInterval` / `clearTimeout` / `clearInterval`。`node:timers` 和 `node:timers/promises` 的具名导入绕过全局补丁，需要模块级 mock。
