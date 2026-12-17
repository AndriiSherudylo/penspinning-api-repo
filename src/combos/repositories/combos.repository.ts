import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { readNumber, readString } from '../../database/sqlite-values.js';
import {
  isSqliteConstraint,
  StorageConflictError,
  StorageReferenceError,
} from '../../database/storage-errors.js';
import type { Combo } from '../entities/combo.entity.js';
import type { ComboTrick } from '../entities/combo-trick.entity.js';

@Injectable()
export class CombosRepository {
  constructor(private readonly database: DatabaseService) {}

  async create(
    combo: Combo,
    steps: Omit<ComboTrick, 'comboTrickId' | 'comboId'>[],
  ): Promise<Combo> {
    const db = this.database.connection;
    return this.database.transaction('combos.create', () => {
      try {
        this.database.execute('combos.insert', () =>
          db
            .prepare('INSERT INTO combos (combo_id, name) VALUES (?, ?)')
            .run(combo.comboId, combo.name),
        );
      } catch (error) {
        if (isSqliteConstraint(error, 1555, 2067)) {
          throw new StorageConflictError('Combo already exists');
        }
        throw error;
      }

      try {
        this.database.execute('comboTricks.insertBatch', () =>
          db
            .prepare(`
            INSERT INTO combo_tricks (combo_trick_id, combo_id, trick_id, position)
            SELECT json_extract(value, '$.id'), ?,
              json_extract(value, '$.trickId'), json_extract(value, '$.position')
            FROM json_each(?)
          `)
            .run(
              combo.comboId,
              JSON.stringify(
                steps.map((step, index) => ({
                  id: `combo-trick-${combo.comboId}-${index + 1}`,
                  trickId: step.trickId,
                  position: step.position,
                })),
              ),
            ),
        );
      } catch (error) {
        if (isSqliteConstraint(error, 2067)) {
          throw new StorageConflictError('Duplicate combo step position');
        }
        if (isSqliteConstraint(error, 1555)) {
          throw new StorageConflictError('Combo step already exists');
        }
        if (isSqliteConstraint(error, 787)) {
          throw new StorageReferenceError('Trick not found');
        }
        throw error;
      }
      return { ...combo };
    });
  }

  async delete(comboId: string): Promise<boolean> {
    return this.database.execute(
      'combos.delete',
      () =>
        this.database.connection
          .prepare('DELETE FROM combos WHERE combo_id = ?')
          .run(comboId).changes !== 0,
    );
  }

  async findAll(): Promise<Combo[]> {
    return this.database.execute('combos.findAll', () =>
      this.database.connection
        .prepare('SELECT combo_id, name FROM combos ORDER BY rowid')
        .all()
        .map((row) => ({
          comboId: readString(row, 'combo_id'),
          name: readString(row, 'name'),
        })),
    );
  }

  async findById(
    comboId: string,
  ): Promise<{ combo: Combo; steps: ComboTrick[] } | null> {
    const db = this.database.connection;
    const combo = this.database.execute('combos.findById', () => {
      const row = db
        .prepare('SELECT combo_id, name FROM combos WHERE combo_id = ?')
        .get(comboId);
      return row
        ? {
            comboId: readString(row, 'combo_id'),
            name: readString(row, 'name'),
          }
        : null;
    });
    if (!combo) return null;
    const steps = this.database.execute('comboTricks.findByCombo', () =>
      db
        .prepare(
          'SELECT * FROM combo_tricks WHERE combo_id = ? ORDER BY position',
        )
        .all(comboId)
        .map((step) => ({
          comboTrickId: readString(step, 'combo_trick_id'),
          comboId: readString(step, 'combo_id'),
          trickId: readString(step, 'trick_id'),
          position: readNumber(step, 'position'),
        })),
    );
    return { combo, steps };
  }
}
