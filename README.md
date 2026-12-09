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

## 结构

```
src/
  app.ts            # 隔离性示例 + 验收
  sandbox.ts        # 沙箱生命周期：资源、worker、状态机
  harness.ts        # worker 侧与主线程的 IPC / 环境变量边界
  app/              # 应用代码（NestJS，不读环境变量）
  preload/          # 假时钟、定时器倍率、模块劫持、全局代理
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
