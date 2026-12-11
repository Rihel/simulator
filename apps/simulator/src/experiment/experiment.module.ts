import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ExperimentController } from './experiment.controller.js'
import { ExperimentDefinitionEntity } from './experiment-definition.entity.js'
import { ExperimentRunEntity } from './experiment-run.entity.js'
import { ExperimentRunnerService } from './experiment-runner.service.js'
import { ExperimentService } from './experiment.service.js'
import { RunController } from './run.controller.js'

@Module({
  imports: [TypeOrmModule.forFeature([ExperimentDefinitionEntity, ExperimentRunEntity])],
  controllers: [ExperimentController, RunController],
  providers: [ExperimentService, ExperimentRunnerService],
  exports: [ExperimentService],
})
export class ExperimentModule {}
