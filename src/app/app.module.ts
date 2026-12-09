import { Module, type DynamicModule } from '@nestjs/common'
import { APP_NAME } from './app.constants.js'
import { DatabaseModule } from './database/database.module.js'
import { RedisModule } from './redis/redis.module.js'
import { TickService } from './tick/tick.service.js'

export type AppOptions = {
  name: string
  databaseFile?: string
  redisUrl?: string
}

@Module({})
export class AppModule {
  static forRoot(options: AppOptions): DynamicModule {
    const imports: DynamicModule[] = []

    if (options.databaseFile) {
      imports.push(DatabaseModule.forRoot(options.databaseFile))
    }
    if (options.redisUrl) {
      imports.push(RedisModule.forRoot(options.redisUrl, options.name))
    }

    return {
      module: AppModule,
      imports,
      providers: [
        { provide: APP_NAME, useValue: options.name },
        TickService,
      ],
    }
  }
}
