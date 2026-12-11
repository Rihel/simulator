/** 测试用空 worker：证明 entry 只需要是一个可执行脚本 */
import { runWorker } from '../../src/index.js'

await runWorker(() => ({ close() {} }))
