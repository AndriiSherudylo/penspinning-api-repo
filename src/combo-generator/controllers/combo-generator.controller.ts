import { Body, Controller, Post } from '@nestjs/common';
import type { Combo } from '../../combos/entities/combo.entity.js';
import type { ComboTrick } from '../../combos/entities/combo-trick.entity.js';
import type { Trick } from '../../tricks/entities/trick.entity.js';
import { ComboGeneratorService } from '../services/combo-generator.service.js';

@Controller('combo-generator')
export class ComboGeneratorController {
  constructor(private readonly generatorService: ComboGeneratorService) {}

  @Post()
  generate(
    @Body()
    body: {
      length?: number;
      user_id?: string;
      userId?: string;
      statuses?: string[];
      save?: boolean;
      combo_id?: string;
      comboId?: string;
      name?: string;
    },
  ): Promise<
    Trick[] | { combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }
  > {
    const length = body.length ?? 0;
    const userId = body.user_id ?? body.userId;

    if (body.save) {
      return this.generatorService.generateAndSave(
        body.combo_id ?? body.comboId ?? '',
        body.name ?? 'Generated combo',
        length,
        userId,
        body.statuses,
      );
    }

    return this.generatorService.generate(length, userId, body.statuses);
  }
}
