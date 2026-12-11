import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { SnakeNamingStrategy } from 'typeorm-naming-strategies'
import { ExperimentModule } from './experiment/experiment.module.js'

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? 3306),
      username: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'mysql123',
      database: process.env.DB_NAME ?? 'simulator',
      namingStrategy: new SnakeNamingStrategy(),
      autoLoadEntities: true,
      // 开发期直接按实体建表；上线前换 migration
      synchronize: true,
    }),
    ExperimentModule,
  ],
})
export class AppModule {}
