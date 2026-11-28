import type { User } from '../entities/user.entity.js';

export interface UsersRepository {
  create(user: User): Promise<User>;
  findById(id: string): Promise<User | null>;
  updateName(id: string, name: string): Promise<User | null>;
  exists(id: string): Promise<boolean>;
}
