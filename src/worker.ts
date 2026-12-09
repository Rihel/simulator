import { runHarness } from './harness.js'

try {
  await runHarness()
} catch (error) {
  console.error('worker 启动失败:', error)
  process.exit(1)
}
