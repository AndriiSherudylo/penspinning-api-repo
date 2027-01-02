import { randomUUID } from 'node:crypto';
import type { SQLOutputValue } from 'node:sqlite';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { readNumber, readString } from '../../database/sqlite-values.js';
import {
  isSqliteConstraint,
  StorageConflictError,
  StorageReferenceError,
} from '../../database/storage-errors.js';
import { type Trick, TrickSlot } from '../entities/trick.entity.js';
import {
  TrickLearningStatus,
  type UserTrick,
} from '../entities/user-trick.entity.js';

type Row = Record<string, SQLOutputValue>;

function mapTrick(row: Row): Trick {
  const startSlot = readNumber(row, 'start_slot');
  const endSlot = readNumber(row, 'end_slot');
  const slots: number[] = Object.values(TrickSlot).filter(
    (value): value is number => typeof value === 'number',
  );
  if (!slots.includes(startSlot) || !slots.includes(endSlot)) {
    throw new Error('Invalid SQLite trick slot');
  }
  return {
    trickId: readString(row, 'trick_id'),
    name: readString(row, 'name'),
    startSlot: startSlot as TrickSlot,
    endSlot: endSlot as TrickSlot,
  };
}

function mapProgress(row: Row): UserTrick {
  const status = readString(row, 'status');
  if (
    status !== TrickLearningStatus.None &&
    status !== TrickLearningStatus.Learning &&
    status !== TrickLearningStatus.Landed &&
    status !== TrickLearningStatus.Mastered
  ) {
    throw new Error('Invalid SQLite progress status');
  }
  return {
    userTrickId: readString(row, 'user_trick_id'),
    userId: readString(row, 'user_id'),
    trickId: readString(row, 'trick_id'),
    status,
  };
}

@Injectable()
export class TricksRepository {
  constructor(private readonly database: DatabaseService) {}

  async create(trick: Trick): Promise<Trick> {
    try {
      this.database.execute('tricks.create', () =>
        this.database.connection
          .prepare(
            'INSERT INTO tricks (trick_id, name, start_slot, end_slot) VALUES (?, ?, ?, ?)',
          )
          .run(trick.trickId, trick.name, trick.startSlot, trick.endSlot),
      );
    } catch (error) {
      if (isSqliteConstraint(error, 1555, 2067)) {
        throw new StorageConflictError('Trick already exists');
      }
      throw error;
    }
    return { ...trick };
  }

  async update(
    trickId: string,
    trick: Omit<Trick, 'trickId'>,
  ): Promise<Trick | null> {
    return this.database.execute('tricks.update', () => {
      const row = this.database.connection
        .prepare(`
          UPDATE tricks
          SET name = ?, start_slot = ?, end_slot = ?
          WHERE trick_id = ?
          RETURNING *
        `)
        .get(trick.name, trick.startSlot, trick.endSlot, trickId);
      return row ? mapTrick(row) : null;
    });
  }

  async delete(trickId: string): Promise<boolean> {
    try {
      const result = this.database.execute('tricks.delete', () =>
        this.database.connection
          .prepare('DELETE FROM tricks WHERE trick_id = ?')
          .run(trickId),
      );
      return result.changes !== 0;
    } catch (error) {
      if (isSqliteConstraint(error, 787)) {
        throw new StorageConflictError('Trick is used by a combo');
      }
      throw error;
    }
  }

  async findAll(): Promise<Trick[]> {
    return this.database.execute('tricks.findAll', () =>
      this.database.connection
        .prepare('SELECT * FROM tricks ORDER BY rowid')
        .all()
        .map(mapTrick),
    );
  }

  async findById(trickId: string): Promise<Trick | null> {
    return this.database.execute('tricks.findById', () => {
      const row = this.database.connection
        .prepare('SELECT * FROM tricks WHERE trick_id = ?')
        .get(trickId);
      return row ? mapTrick(row) : null;
    });
  }

  async findByIds(trickIds: string[]): Promise<Trick[]> {
    return this.database.execute('tricks.findByIds', () =>
      this.database.connection
        .prepare(
          'SELECT * FROM tricks WHERE trick_id IN (SELECT value FROM json_each(?))',
        )
        .all(JSON.stringify(trickIds))
        .map(mapTrick),
    );
  }

  async createUserTrick(
    userId: string,
    trickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick> {
    const progress: UserTrick = {
      userTrickId: `progress-${randomUUID()}`,
      userId,
      trickId,
      status,
    };
    try {
      this.database.execute('userTricks.create', () =>
        this.database.connection
          .prepare(
            'INSERT INTO user_tricks (user_trick_id, user_id, trick_id, status) VALUES (?, ?, ?, ?)',
          )
          .run(progress.userTrickId, userId, trickId, status),
      );
    } catch (error) {
      if (isSqliteConstraint(error, 2067)) {
        throw new StorageConflictError(
          'Progress for this user and trick already exists',
        );
      }
      if (isSqliteConstraint(error, 1555)) {
        throw new StorageConflictError('User trick progress already exists');
      }
      if (isSqliteConstraint(error, 787)) {
        throw new StorageReferenceError('Referenced user or trick not found');
      }
      throw error;
    }
    return progress;
  }

  async findUserTricks(userId: string): Promise<UserTrick[]> {
    return this.database.execute('userTricks.findByUser', () =>
      this.database.connection
        .prepare('SELECT * FROM user_tricks WHERE user_id = ? ORDER BY rowid')
        .all(userId)
        .map(mapProgress),
    );
  }

  async findUserTrickById(userTrickId: string): Promise<UserTrick | null> {
    return this.database.execute('userTricks.findById', () => {
      const row = this.database.connection
        .prepare('SELECT * FROM user_tricks WHERE user_trick_id = ?')
        .get(userTrickId);
      return row ? mapProgress(row) : null;
    });
  }

  async findUserTrickByPair(
    userId: string,
    trickId: string,
  ): Promise<UserTrick | null> {
    return this.database.execute('userTricks.findByPair', () => {
      const row = this.database.connection
        .prepare('SELECT * FROM user_tricks WHERE user_id = ? AND trick_id = ?')
        .get(userId, trickId);
      return row ? mapProgress(row) : null;
    });
  }

  async updateUserTrickStatus(
    userTrickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick | null> {
    return this.database.execute('userTricks.updateById', () => {
      const row = this.database.connection
        .prepare(
          'UPDATE user_tricks SET status = ? WHERE user_trick_id = ? RETURNING *',
        )
        .get(status, userTrickId);
      return row ? mapProgress(row) : null;
    });
  }

  async updateUserTrickStatusByPair(
    userId: string,
    trickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick | null> {
    return this.database.execute('userTricks.updateByPair', () => {
      const row = this.database.connection
        .prepare(
          'UPDATE user_tricks SET status = ? WHERE user_id = ? AND trick_id = ? RETURNING *',
        )
        .get(status, userId, trickId);
      return row ? mapProgress(row) : null;
    });
  }

  async updateUserTrickStatusForUser(
    userId: string,
    userTrickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick | null> {
    return this.database.execute('userTricks.updateForUser', () => {
      const row = this.database.connection
        .prepare(`
          UPDATE user_tricks
          SET status = ?
          WHERE user_id = ? AND user_trick_id = ?
          RETURNING *
        `)
        .get(status, userId, userTrickId);
      return row ? mapProgress(row) : null;
    });
  }

  async deleteUserTrickByIdForUser(
    userId: string,
    userTrickId: string,
  ): Promise<boolean> {
    return this.database.execute(
      'userTricks.deleteForUser',
      () =>
        this.database.connection
          .prepare(
            'DELETE FROM user_tricks WHERE user_id = ? AND user_trick_id = ?',
          )
          .run(userId, userTrickId).changes > 0,
    );
  }

  async deleteUserTrickByPair(
    userId: string,
    trickId: string,
  ): Promise<boolean> {
    return this.database.execute(
      'userTricks.deleteByPair',
      () =>
        this.database.connection
          .prepare('DELETE FROM user_tricks WHERE user_id = ? AND trick_id = ?')
          .run(userId, trickId).changes > 0,
    );
  }
}
