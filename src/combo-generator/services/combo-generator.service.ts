import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { Combo } from '../../combos/entities/combo.entity.js';
import type { ComboTrick } from '../../combos/entities/combo-trick.entity.js';
import { CombosService } from '../../combos/services/combos.service.js';
import type { Trick } from '../../tricks/entities/trick.entity.js';
import { TricksService } from '../../tricks/services/tricks.service.js';

@Injectable()
export class ComboGeneratorService {
  constructor(
    private readonly tricksService: TricksService,
    private readonly combosService: CombosService,
  ) {}

  async generate(length: number): Promise<Trick[]> {
    if (!Number.isInteger(length) || length < 1) {
      throw new BadRequestException('Length must be a positive integer');
    }

    const pool = await this.tricksService.findAll();
    if (!pool.length) {
      throw new BadRequestException('No tricks available for generation');
    }

    const findChain = (chain: Trick[]): Trick[] | null => {
      if (chain.length === length) return chain;

      const candidates = chain.length
        ? pool.filter(
            (trick) => trick.startSlot === chain[chain.length - 1].endSlot,
          )
        : pool;

      for (const candidate of candidates) {
        const result = findChain([...chain, candidate]);
        if (result) return result;
      }

      return null;
    };

    const chain = findChain([]);
    if (!chain) {
      throw new BadRequestException(
        'Unable to build a compatible combo for the requested length',
      );
    }
    return chain;
  }

  async generateAndSave(
    length: number,
    comboId?: string,
    name = 'Generated combo',
  ): Promise<{ combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }> {
    const tricks = await this.generate(length);
    const generatedComboId = comboId?.trim() || `combo-${randomUUID()}`;

    return this.combosService.create(
      generatedComboId,
      name,
      tricks.map((trick) => trick.trickId),
    );
  }
}
