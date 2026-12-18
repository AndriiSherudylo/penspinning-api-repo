import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { TricksModule } from '../tricks/tricks.module.js';
import { CombosController } from './controllers/combos.controller.js';
import { CombosRepository } from './repositories/combos.repository.js';
import { CombosService } from './services/combos.service.js';

@Module({
  imports: [CommonModule, DatabaseModule, TricksModule],
  controllers: [CombosController],
  providers: [CombosRepository, CombosService],
  exports: [CombosService],
})
export class CombosModule {}
