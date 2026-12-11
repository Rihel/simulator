import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common'
import { ExperimentRunnerService } from './experiment-runner.service.js'
import { ExperimentService, type CreateExperimentInput } from './experiment.service.js'

@Controller('experiments')
export class ExperimentController {
  constructor(
    @Inject(ExperimentService) private readonly experiments: ExperimentService,
    @Inject(ExperimentRunnerService) private readonly runner: ExperimentRunnerService,
  ) {}

  @Post()
  create(@Body() body: CreateExperimentInput) {
    return this.experiments.createDefinition(body)
  }

  @Get()
  list() {
    return this.experiments.listDefinitions()
  }

  @Post(':id/run')
  run(@Param('id') id: string) {
    return this.runner.start(id)
  }

  @Get(':id/runs')
  runs(@Param('id') id: string) {
    return this.experiments.listRuns(id)
  }
}
