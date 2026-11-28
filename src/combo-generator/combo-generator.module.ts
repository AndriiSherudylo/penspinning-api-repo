import { Module } from '@nestjs/common';
import { CombosModule } from '../combos/combos.module.js';
import { CommonModule } from '../common/common.module.js';
import { TricksModule } from '../tricks/tricks.module.js';
import { ComboGeneratorController } from './controllers/combo-generator.controller.js';
import { ComboGeneratorService } from './services/combo-generator.service.js';

@Module({
  imports: [CommonModule, TricksModule, CombosModule],
  controllers: [ComboGeneratorController],
  providers: [ComboGeneratorService],
})
export class ComboGeneratorModule {}
