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

  async generate(
    length: number,
    userId?: string,
    statuses?: string[],
  ): Promise<Trick[]> {
    if (!Number.isInteger(length) || length < 1) {
      throw new BadRequestException('Length must be a positive integer');
    }

    let pool = await this.tricksService.findAll();

    if (userId) {
      const progress = await this.tricksService.getProgress(userId);
      const allowedStatuses = new Set(
        statuses ?? ['learning', 'landed', 'mastered'],
      );
      const allowedTrickIds = new Set(
        progress
          .filter((item) => allowedStatuses.has(item.status))
          .map((item) => item.trickId),
      );
      pool = pool.filter((trick) => allowedTrickIds.has(trick.trickId));
    }

    if (!pool.length) {
      throw new BadRequestException('No tricks available for generation');
    }

    const findChain = (
      chain: Trick[],
      usedTrickIds: Set<string>,
    ): Trick[] | null => {
      if (chain.length === length) return chain;

      const candidates = chain.length
        ? pool.filter(
            (trick) => trick.startSlot === chain[chain.length - 1].endSlot,
          )
        : pool;

      for (const candidate of candidates) {
        if (usedTrickIds.has(candidate.trickId)) continue;

        const nextChain = [...chain, candidate];
        const nextUsed = new Set(usedTrickIds);
        nextUsed.add(candidate.trickId);
        const result = findChain(nextChain, nextUsed);
        if (result) return result;
      }
      return null;
    };

    const chain = findChain([], new Set());
    if (!chain) {
      throw new BadRequestException(
        'Unable to build a compatible combo for the requested length',
      );
    }
    return chain;
  }

  async generateAndSave(
    comboId: string,
    name: string,
    length: number,
    userId?: string,
    statuses?: string[],
  ): Promise<{ combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }> {
    const tricks = await this.generate(length, userId, statuses);
    return this.combosService.create(
      comboId,
      name,
      tricks.map((trick) => trick.trickId),
    );
  }
}
