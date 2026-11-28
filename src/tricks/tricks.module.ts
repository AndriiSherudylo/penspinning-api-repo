import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module.js';
import { UsersModule } from '../users/users.module.js';
import { TricksController } from './controllers/tricks.controller.js';
import { TricksService } from './services/tricks.service.js';

@Module({
  imports: [CommonModule, UsersModule],
  controllers: [TricksController],
  providers: [TricksService],
  exports: [TricksService],
})
export class TricksModule {}
