import { Module, type DynamicModule } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ProbeService } from './probe.service.js'
import { SandboxProbe } from './sandbox-probe.entity.js'

@Module({})
export class DatabaseModule {
  static forRoot(databaseFile: string): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: databaseFile,
          entities: [SandboxProbe],
          synchronize: false,
          logging: false,
          retryAttempts: 1,
        }),
        TypeOrmModule.forFeature([SandboxProbe]),
      ],
      providers: [ProbeService],
      exports: [ProbeService],
    }
  }
}
