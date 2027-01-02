import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { throwStorageException } from '../../common/storage-exception.js';
import type { User } from '../entities/user.entity.js';
import { UsersRepository } from '../repositories/users.repository.js';

@Injectable()
export class UsersService {
  constructor(private readonly repository: UsersRepository) {}

  async create(userId: string, name: string): Promise<User> {
    if (
      typeof userId !== 'string' ||
      typeof name !== 'string' ||
      !userId.trim() ||
      !name.trim()
    ) {
      throw new BadRequestException('UserID and name are required');
    }
    if (await this.repository.exists(userId)) {
      throw new ConflictException('User already exists');
    }
    try {
      return await this.repository.create({ userId, name });
    } catch (error) {
      throwStorageException(error);
    }
  }

  async findById(userId: string): Promise<User> {
    const user = await this.repository.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateName(userId: string, name: string): Promise<User> {
    if (typeof name !== 'string' || !name.trim()) {
      throw new BadRequestException('Name is required');
    }
    const user = await this.repository.updateName(userId, name);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async delete(userId: string): Promise<void> {
    if (!(await this.repository.delete(userId))) {
      throw new NotFoundException('User not found');
    }
  }

  exists(userId: string): Promise<boolean> {
    return this.repository.exists(userId);
  }
}
