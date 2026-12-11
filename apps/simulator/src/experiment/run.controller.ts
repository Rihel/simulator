import { Controller, Get, Inject, Param } from '@nestjs/common'
import { ExperimentService } from './experiment.service.js'

@Controller('runs')
export class RunController {
  constructor(@Inject(ExperimentService) private readonly experiments: ExperimentService) {}

  @Get()
  list() {
    return this.experiments.listAllRuns()
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.experiments.getRun(id)
  }
}
