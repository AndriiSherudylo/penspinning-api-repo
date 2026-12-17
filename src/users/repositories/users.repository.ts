import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { readString } from '../../database/sqlite-values.js';
import {
  isSqliteConstraint,
  StorageConflictError,
} from '../../database/storage-errors.js';
import type { User } from '../entities/user.entity.js';

@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  async create(user: User): Promise<User> {
    try {
      this.database.connection
        .prepare('INSERT INTO users (user_id, name) VALUES (?, ?)')
        .run(user.userId, user.name);
    } catch (error) {
      if (isSqliteConstraint(error, 1555, 2067)) {
        throw new StorageConflictError('User already exists');
      }
      throw error;
    }
    return { ...user };
  }

  async findById(userId: string): Promise<User | null> {
    const row = this.database.connection
      .prepare('SELECT user_id, name FROM users WHERE user_id = ?')
      .get(userId);
    return row
      ? { userId: readString(row, 'user_id'), name: readString(row, 'name') }
      : null;
  }

  async updateName(userId: string, name: string): Promise<User | null> {
    const row = this.database.connection
      .prepare(
        'UPDATE users SET name = ? WHERE user_id = ? RETURNING user_id, name',
      )
      .get(name, userId);
    return row
      ? { userId: readString(row, 'user_id'), name: readString(row, 'name') }
      : null;
  }

  async exists(userId: string): Promise<boolean> {
    return Boolean(
      this.database.connection
        .prepare('SELECT 1 FROM users WHERE user_id = ?')
        .get(userId),
    );
  }
}
