import { execFileSync } from 'node:child_process';
import { Controller, Get } from '@nestjs/common';

@Controller('version')
export class VersionController {
  private readonly version: string;

  constructor() {
    this.version = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  }

  @Get()
  getVersion(): string {
    return this.version;
  }
}
