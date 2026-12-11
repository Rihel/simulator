import type { INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule, type AppOptions } from './app.module.js'

/** 只负责启动 Nest 应用，不接触主线程 IPC */
export async function createApp(options: AppOptions): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(AppModule.forRoot(options), {
    logger: ['error', 'warn'],
  })
}
