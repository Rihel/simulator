import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'
import { SandboxProbe } from './sandbox-probe.entity.js'

@Injectable()
export class ProbeService {
  constructor(
    @InjectRepository(SandboxProbe)
    private readonly repository: Repository<SandboxProbe>,
  ) {}

  findMessage() {
    return this.repository.findOneBy({ key: 'message' })
  }
}
