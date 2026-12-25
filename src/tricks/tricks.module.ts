import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { UsersModule } from '../users/users.module.js';
import { TricksController } from './controllers/tricks.controller.js';
import {
  UserTrickRecordsController,
  UserTricksController,
} from './controllers/user-tricks.controller.js';
import { TricksRepository } from './repositories/tricks.repository.js';
import { TricksService } from './services/tricks.service.js';

@Module({
  imports: [CommonModule, DatabaseModule, UsersModule],
  controllers: [
    TricksController,
    UserTricksController,
    UserTrickRecordsController,
  ],
  providers: [TricksRepository, TricksService],
  exports: [TricksService],
})
export class TricksModule {}
