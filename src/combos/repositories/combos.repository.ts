import { ConflictException, Injectable } from '@nestjs/common';
import type { Combo } from '../entities/combo.entity.js';
import type { ComboTrick } from '../entities/combo-trick.entity.js';

@Injectable()
export class CombosRepository {
  private readonly combos = new Map<string, Combo>([
    ['combo-1', { comboId: 'combo-1', name: 'Starter chain' }],
  ]);

  private readonly steps = new Map<string, ComboTrick[]>([
    [
      'combo-1',
      [
        {
          comboTrickId: 'combo-trick-1',
          comboId: 'combo-1',
          trickId: 'trick-1',
          position: 1,
        },
        {
          comboTrickId: 'combo-trick-2',
          comboId: 'combo-1',
          trickId: 'trick-2',
          position: 2,
        },
      ],
    ],
  ]);

  async create(
    combo: Combo,
    steps: Omit<ComboTrick, 'comboTrickId' | 'comboId'>[],
  ): Promise<Combo> {
    if (this.combos.has(combo.comboId)) {
      throw new ConflictException('Combo already exists');
    }
    if (new Set(steps.map((step) => step.position)).size !== steps.length) {
      throw new ConflictException('Duplicate combo step position');
    }
    this.combos.set(combo.comboId, { ...combo });
    this.steps.set(
      combo.comboId,
      steps.map((step, index) => ({
        comboTrickId: `combo-trick-${combo.comboId}-${index + 1}`,
        comboId: combo.comboId,
        trickId: step.trickId,
        position: step.position,
      })),
    );
    return { ...combo };
  }

  async delete(comboId: string): Promise<boolean> {
    this.steps.delete(comboId);
    return this.combos.delete(comboId);
  }

  async findAll(): Promise<Combo[]> {
    return [...this.combos.values()];
  }

  async findById(
    comboId: string,
  ): Promise<{ combo: Combo; steps: ComboTrick[] } | null> {
    const combo = this.combos.get(comboId);
    if (!combo) return null;
    return {
      combo: { ...combo },
      steps: [...(this.steps.get(comboId) ?? [])].sort(
        (left, right) => left.position - right.position,
      ),
    };
  }
}
