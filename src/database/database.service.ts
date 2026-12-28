import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { BusinessProcessContextStore } from '../common/context/business-process-context.js';
import { CommonLoggerService } from '../common/services/common-logger.service.js';

const createComboIdempotencyTable = `
  CREATE TABLE combo_idempotency (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    request_hash TEXT NOT NULL,
    response_json TEXT NOT NULL CHECK (json_valid(response_json))
  )
`;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly connection: DatabaseSync;

  constructor(
    private readonly logger: CommonLoggerService,
    private readonly contextStore: BusinessProcessContextStore,
  ) {
    this.connection = this.contextStore.run(
      { businessProcessId: `startup-${randomUUID()}` },
      () =>
        this.execute('startup', () => {
          const path = process.env.SQLITE_PATH ?? 'penspinning.sqlite';
          if (!path.trim()) {
            throw new Error('SQLITE_PATH must not be empty');
          }
          const connection = new DatabaseSync(path, { timeout: 5000 });
          try {
            connection.exec('PRAGMA foreign_keys = ON');
            const check = connection.prepare('PRAGMA quick_check').get();
            if (check?.quick_check !== 'ok') {
              throw new Error('SQLite integrity check failed');
            }
            this.initialize(connection);
            if (connection.prepare('PRAGMA foreign_key_check').get()) {
              throw new Error('SQLite foreign key check failed');
            }
            return connection;
          } catch (error) {
            connection.close();
            throw error;
          }
        }),
    );
  }

  onModuleDestroy(): void {
    this.contextStore.run(
      { businessProcessId: `shutdown-${randomUUID()}` },
      () => this.execute('shutdown', () => this.connection.close()),
    );
  }

  execute<T>(operation: string, callback: () => T): T {
    return this.contextStore.runWithFallback(() => {
      this.logger.log(`Database ${operation} started`);
      try {
        const result = callback();
        this.logger.log(`Database ${operation} succeeded`);
        return result;
      } catch (error) {
        this.logger.warn(`Database ${operation} failed`);
        throw error;
      }
    });
  }

  transaction<T>(operation: string, callback: () => T): T {
    return this.contextStore.runWithFallback(() =>
      this.runTransaction(this.connection, operation, callback),
    );
  }

  private runTransaction<T>(
    connection: DatabaseSync,
    operation: string,
    callback: () => T,
  ): T {
    this.execute(`${operation}.begin`, () =>
      connection.exec('BEGIN IMMEDIATE'),
    );
    try {
      const result = callback();
      this.execute(`${operation}.commit`, () => connection.exec('COMMIT'));
      return result;
    } catch (error) {
      try {
        this.execute(`${operation}.rollback`, () =>
          connection.exec('ROLLBACK'),
        );
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Transaction rollback failed',
        );
      }
      throw error;
    }
  }

  private initialize(connection: DatabaseSync): void {
    this.runTransaction(connection, 'schema', () => {
      const version = connection
        .prepare('PRAGMA user_version')
        .get()?.user_version;
      if (version === 0) {
        const existing = connection
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
          )
          .get();
        if (existing) throw new Error('Unrecognized SQLite schema');
        connection.exec(`
          CREATE TABLE users (
            user_id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL
          );
          CREATE TABLE tricks (
            trick_id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            start_slot INTEGER NOT NULL CHECK (start_slot IN (1, 2, 3, 4, 12, 13, 14, 23, 24, 34)),
            end_slot INTEGER NOT NULL CHECK (end_slot IN (1, 2, 3, 4, 12, 13, 14, 23, 24, 34))
          );
          CREATE TABLE user_tricks (
            user_trick_id TEXT PRIMARY KEY NOT NULL,
            user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            trick_id TEXT NOT NULL REFERENCES tricks(trick_id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'learning', 'landed', 'mastered')),
            UNIQUE (user_id, trick_id)
          );
          CREATE TABLE combos (
            combo_id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL
          );
          CREATE TABLE combo_tricks (
            combo_trick_id TEXT PRIMARY KEY NOT NULL,
            combo_id TEXT NOT NULL REFERENCES combos(combo_id) ON DELETE CASCADE,
            trick_id TEXT NOT NULL REFERENCES tricks(trick_id) ON DELETE NO ACTION,
            position INTEGER NOT NULL CHECK (typeof(position) = 'integer' AND position > 0),
            UNIQUE (combo_id, position)
          );
          CREATE INDEX user_tricks_trick_id_idx ON user_tricks(trick_id);
          CREATE INDEX combo_tricks_trick_id_idx ON combo_tricks(trick_id);

          INSERT INTO users VALUES ('user-1', 'Alex'), ('user-2', 'Mia');
          INSERT INTO tricks VALUES
            ('trick-1', 'Thumb Around', 12, 12),
            ('trick-2', 'Finger Pass', 12, 23),
            ('trick-3', 'Sonic', 23, 34),
            ('trick-4', 'Infinity', 34, 12);
          INSERT INTO combos VALUES ('combo-1', 'Starter chain');
          INSERT INTO combo_tricks VALUES
            ('combo-trick-1', 'combo-1', 'trick-1', 1),
            ('combo-trick-2', 'combo-1', 'trick-2', 2);
        `);
        connection.exec(createComboIdempotencyTable);
      } else if (version === 1) {
        connection.exec(createComboIdempotencyTable);
      } else if (version !== 2) {
        throw new Error('Unsupported SQLite schema version');
      }

      for (const sql of [
        'SELECT user_id, name FROM users LIMIT 0',
        'SELECT trick_id, name, start_slot, end_slot FROM tricks LIMIT 0',
        'SELECT user_trick_id, user_id, trick_id, status FROM user_tricks LIMIT 0',
        'SELECT combo_id, name FROM combos LIMIT 0',
        'SELECT combo_trick_id, combo_id, trick_id, position FROM combo_tricks LIMIT 0',
        'SELECT idempotency_key, request_hash, response_json FROM combo_idempotency LIMIT 0',
      ]) {
        connection.prepare(sql);
      }
      connection.exec('PRAGMA user_version = 2');
    });
  }
}
