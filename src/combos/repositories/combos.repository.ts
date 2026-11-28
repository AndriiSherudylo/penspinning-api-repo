import type { Combo } from '../entities/combo.entity.js';
import type { ComboTrick } from '../entities/combo-trick.entity.js';

export interface CombosRepository {
  create(
    combo: Combo,
    steps: Omit<ComboTrick, 'id' | 'comboId'>[],
  ): Promise<Combo>;
  delete(id: string): Promise<boolean>;
  findAll(): Promise<Combo[]>;
  findById(id: string): Promise<{ combo: Combo; steps: ComboTrick[] } | null>;
}
