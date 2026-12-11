/**
 * worker 入口：在沙箱子进程里执行。
 * preload 已经先于本文件安装好（假时钟 / 模块劫持 / 补丁），
 * 所以这里直接按普通方式启动应用即可。
 */
import { runWorker } from '@repo/sandbox'
import { createApp } from '@app/app'

try {
  await runWorker(({ name }) => createApp({ name }))
} catch (error) {
  console.error('worker 启动失败:', error)
  process.exit(1)
}
