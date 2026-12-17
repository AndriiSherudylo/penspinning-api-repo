import { Injectable } from '@nestjs/common';
import type { User } from '../entities/user.entity.js';

@Injectable()
export class UsersRepository {
  private readonly users = new Map<string, User>([
    ['user-1', { userId: 'user-1', name: 'Alex' }],
    ['user-2', { userId: 'user-2', name: 'Mia' }],
  ]);

  async create(user: User): Promise<User> {
    const created = { ...user };
    this.users.set(created.userId, created);
    return created;
  }

  async findById(userId: string): Promise<User | null> {
    return this.users.get(userId) ?? null;
  }

  async updateName(userId: string, name: string): Promise<User | null> {
    const user = await this.findById(userId);
    if (!user) return null;

    const updated = { ...user, name };
    this.users.set(userId, updated);
    return updated;
  }

  async exists(userId: string): Promise<boolean> {
    return this.users.has(userId);
  }
}
