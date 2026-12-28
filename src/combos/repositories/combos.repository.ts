import { randomUUID } from 'node:crypto';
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

export interface ComboIdempotencyRecord {
  requestHash: string;
  responseJson: string;
}

export interface ComboIdempotencyInput extends ComboIdempotencyRecord {
  key: string;
}

@Injectable()
export class CombosRepository {
  constructor(private readonly database: DatabaseService) {}

  async create(
    combo: Combo,
    steps: Omit<ComboTrick, 'comboTrickId' | 'comboId'>[],
  ): Promise<Combo> {
    return this.database.transaction('combos.create', () => {
      this.insertComboAndSteps(combo, steps);
      return { ...combo };
    });
  }

  async findIdempotencyRecord(
    key: string,
  ): Promise<ComboIdempotencyRecord | null> {
    return this.database.execute('combos.idempotency.findByKey', () => {
      const row = this.database.connection
        .prepare(
          'SELECT request_hash, response_json FROM combo_idempotency WHERE idempotency_key = ?',
        )
        .get(key);
      return row
        ? {
            requestHash: readString(row, 'request_hash'),
            responseJson: readString(row, 'response_json'),
          }
        : null;
    });
  }

  async createIdempotent(
    combo: Combo,
    steps: Omit<ComboTrick, 'comboTrickId' | 'comboId'>[],
    idempotency: ComboIdempotencyInput,
  ): Promise<string> {
    return this.database.transaction('combos.create', () => {
      const existing = this.database.execute(
        'combos.idempotency.findByKey',
        () => {
          const row = this.database.connection
            .prepare(
              'SELECT request_hash, response_json FROM combo_idempotency WHERE idempotency_key = ?',
            )
            .get(idempotency.key);
          return row
            ? {
                requestHash: readString(row, 'request_hash'),
                responseJson: readString(row, 'response_json'),
              }
            : null;
        },
      );
      if (existing) {
        if (existing.requestHash !== idempotency.requestHash) {
          throw new StorageConflictError(
            'Idempotency key already used with a different request',
          );
        }
        return existing.responseJson;
      }

      this.insertComboAndSteps(combo, steps);
      try {
        this.database.execute('combos.idempotency.insert', () =>
          this.database.connection
            .prepare(`
              INSERT INTO combo_idempotency
                (idempotency_key, request_hash, response_json)
              VALUES (?, ?, ?)
            `)
            .run(
              idempotency.key,
              idempotency.requestHash,
              idempotency.responseJson,
            ),
        );
      } catch (error) {
        if (isSqliteConstraint(error, 1555, 2067)) {
          throw new StorageConflictError(
            'Idempotency key already used with a different request',
          );
        }
        throw error;
      }
      return idempotency.responseJson;
    });
  }

  async addStep(
    comboId: string,
    trickId: string,
    position: number,
  ): Promise<ComboTrick> {
    const step: ComboTrick = {
      comboTrickId: `combo-trick-${randomUUID()}`,
      comboId,
      trickId,
      position,
    };
    try {
      this.database.transaction('comboTricks.create', () =>
        this.database.execute('comboTricks.insert', () =>
          this.database.connection
            .prepare(`
              INSERT INTO combo_tricks (combo_trick_id, combo_id, trick_id, position)
              VALUES (?, ?, ?, ?)
            `)
            .run(step.comboTrickId, comboId, trickId, position),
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
        throw new StorageReferenceError('Combo or trick not found');
      }
      throw error;
    }
    return step;
  }

  async updateStep(
    comboId: string,
    comboTrickId: string,
    trickId: string | undefined,
    position: number | undefined,
  ): Promise<ComboTrick | null> {
    try {
      return this.database.transaction('comboTricks.update', () => {
        const db = this.database.connection;
        const steps = this.database.execute('comboTricks.findForUpdate', () =>
          db
            .prepare(
              'SELECT * FROM combo_tricks WHERE combo_id = ? ORDER BY position',
            )
            .all(comboId)
            .map((row) => ({
              comboTrickId: readString(row, 'combo_trick_id'),
              comboId: readString(row, 'combo_id'),
              trickId: readString(row, 'trick_id'),
              position: readNumber(row, 'position'),
            })),
        );
        const index = steps.findIndex(
          (step) => step.comboTrickId === comboTrickId,
        );
        if (index < 0) return null;

        const updatedSteps = [...steps];
        const [step] = updatedSteps.splice(index, 1);
        const nextPosition = position ?? step.position;
        if (position !== undefined && position !== step.position) {
          updatedSteps.splice(nextPosition - 1, 0, {
            ...step,
            position: nextPosition,
          });
          const offset = steps.length + 1;
          this.database.execute('comboTricks.shiftPositions', () =>
            db
              .prepare(
                'UPDATE combo_tricks SET position = position + ? WHERE combo_id = ?',
              )
              .run(offset, comboId),
          );
          const setPosition = db.prepare(`
            UPDATE combo_tricks
            SET position = ?, trick_id = CASE WHEN combo_trick_id = ? THEN COALESCE(?, trick_id) ELSE trick_id END
            WHERE combo_id = ? AND combo_trick_id = ?
          `);
          for (const [stepIndex, current] of updatedSteps.entries()) {
            this.database.execute('comboTricks.setPosition', () =>
              setPosition.run(
                stepIndex + 1,
                comboTrickId,
                trickId ?? null,
                comboId,
                current.comboTrickId,
              ),
            );
          }
        } else if (trickId !== undefined) {
          this.database.execute('comboTricks.updateTrick', () =>
            db
              .prepare(`
                UPDATE combo_tricks SET trick_id = ?
                WHERE combo_id = ? AND combo_trick_id = ?
              `)
              .run(trickId, comboId, comboTrickId),
          );
        }

        const row = this.database.execute('comboTricks.findUpdated', () =>
          db
            .prepare(
              'SELECT * FROM combo_tricks WHERE combo_id = ? AND combo_trick_id = ?',
            )
            .get(comboId, comboTrickId),
        );
        return row
          ? {
              comboTrickId: readString(row, 'combo_trick_id'),
              comboId: readString(row, 'combo_id'),
              trickId: readString(row, 'trick_id'),
              position: readNumber(row, 'position'),
            }
          : null;
      });
    } catch (error) {
      if (isSqliteConstraint(error, 2067)) {
        throw new StorageConflictError('Duplicate combo step position');
      }
      if (isSqliteConstraint(error, 787)) {
        throw new StorageReferenceError('Trick not found');
      }
      throw error;
    }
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

  private insertComboAndSteps(
    combo: Combo,
    steps: Omit<ComboTrick, 'comboTrickId' | 'comboId'>[],
  ): void {
    const db = this.database.connection;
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
  }
}
