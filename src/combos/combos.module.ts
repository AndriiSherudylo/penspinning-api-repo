import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module.js';
import { TricksModule } from '../tricks/tricks.module.js';
import { CombosController } from './controllers/combos.controller.js';
import { CombosService } from './services/combos.service.js';

@Module({
  imports: [CommonModule, TricksModule],
  controllers: [CombosController],
  providers: [CombosService],
  exports: [CombosService],
})
export class CombosModule {}
