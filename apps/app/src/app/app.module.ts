import { Module, type DynamicModule } from '@nestjs/common'
import { APP_NAME } from './app.constants.js'
import { TickService } from './tick/tick.service.js'

export type AppOptions = {
  name: string
}

@Module({})
export class AppModule {
  static forRoot(options: AppOptions): DynamicModule {
    return {
      module: AppModule,
      providers: [{ provide: APP_NAME, useValue: options.name }, TickService],
    }
  }
}
