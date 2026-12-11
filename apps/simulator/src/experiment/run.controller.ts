import { Controller, Get, Inject, Param, Post } from '@nestjs/common'
import { ExperimentRunnerService } from './experiment-runner.service.js'
import { ExperimentService } from './experiment.service.js'

@Controller('runs')
export class RunController {
  constructor(
    @Inject(ExperimentService) private readonly experiments: ExperimentService,
    @Inject(ExperimentRunnerService) private readonly runner: ExperimentRunnerService,
  ) {}

  @Get()
  list() {
    return this.experiments.listAllRuns()
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.experiments.getRun(id)
  }

  @Post(':id/pause')
  pause(@Param('id') id: string) {
    return this.runner.pause(id)
  }

  @Post(':id/resume')
  resume(@Param('id') id: string) {
    return this.runner.resume(id)
  }
}
