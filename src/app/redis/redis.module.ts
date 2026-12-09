import { Module, type DynamicModule } from '@nestjs/common'
import { createClient, type RedisClientType } from '@redis/client'
import { REDIS_CLIENT, REDIS_SANDBOX_NAME } from './redis.constants.js'
import { RedisService } from './redis.service.js'

@Module({})
export class RedisModule {
  static forRoot(redisUrl: string, sandboxName: string): DynamicModule {
    return {
      module: RedisModule,
      providers: [
        {
          provide: REDIS_CLIENT,
          useFactory: async (): Promise<RedisClientType> => {
            const client = createClient({
              url: redisUrl,
              socket: { connectTimeout: 1000, reconnectStrategy: false },
            })
            client.on('error', (error) => {
              console.error(`[${sandboxName}] redis error:`, error.message)
            })
            await client.connect()
            return client
          },
        },
        { provide: REDIS_SANDBOX_NAME, useValue: sandboxName },
        RedisService,
      ],
      exports: [REDIS_CLIENT, RedisService],
    }
  }
}
