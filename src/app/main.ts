import type { INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule, type AppOptions } from './app.module.js'
import { ProbeService } from './database/probe.service.js'
import { RedisProbeService } from './redis/redis-probe.service.js'

/** 只负责启动 Nest 应用和启动探针，不接触主线程 IPC */
export async function createApp(
  options: AppOptions,
): Promise<INestApplicationContext> {
  const app = await NestFactory.createApplicationContext(
    AppModule.forRoot(options),
    { logger: ['error', 'warn'] },
  )

  try {
    if (options.databaseFile) {
      const probe = app.get(ProbeService)
      console.log(`[${options.name}] typeorm probe:`, await probe.findMessage())
    }

    if (options.redisUrl) {
      const redis = app.get(RedisProbeService)
      console.log(`[${options.name}] redis ping:`, await redis.ping())
    }
  } catch (error) {
    await app.close()
    throw error
  }

  return app
}
