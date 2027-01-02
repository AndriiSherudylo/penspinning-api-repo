import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CommonLoggerService } from '../../common/services/common-logger.service.js';
import { throwStorageException } from '../../common/storage-exception.js';
import { UsersService } from '../../users/services/users.service.js';
import { type Trick, TrickSlot } from '../entities/trick.entity.js';
import {
  TrickLearningStatus,
  type UserTrick,
} from '../entities/user-trick.entity.js';
import { TricksRepository } from '../repositories/tricks.repository.js';

@Injectable()
export class TricksService {
  constructor(
    private readonly repository: TricksRepository,
    private readonly usersService: UsersService,
    private readonly logger: CommonLoggerService,
  ) {}

  async create(
    trickId: string,
    name: string,
    startSlot: number,
    endSlot: number,
  ): Promise<Trick> {
    if (
      typeof trickId !== 'string' ||
      typeof name !== 'string' ||
      !trickId.trim() ||
      !name.trim()
    ) {
      throw new BadRequestException('TrickID and name are required');
    }
    if (!this.isValidSlot(startSlot) || !this.isValidSlot(endSlot)) {
      throw new BadRequestException('Invalid trick slot');
    }
    if (await this.repository.findById(trickId)) {
      throw new ConflictException('Trick already exists');
    }

    try {
      return await this.repository.create({
        trickId,
        name,
        startSlot: startSlot as TrickSlot,
        endSlot: endSlot as TrickSlot,
      });
    } catch (error) {
      throwStorageException(error);
    }
  }

  findAll(): Promise<Trick[]> {
    return this.repository.findAll();
  }

  async findById(trickId: string): Promise<Trick> {
    const trick = await this.repository.findById(trickId);
    if (!trick) throw new NotFoundException('Trick not found');
    return trick;
  }

  async update(
    trickId: string,
    name: string | undefined,
    startSlot: number | undefined,
    endSlot: number | undefined,
  ): Promise<Trick> {
    const current = await this.findById(trickId);
    const updatedName = name ?? current.name;
    const updatedStartSlot = startSlot ?? current.startSlot;
    const updatedEndSlot = endSlot ?? current.endSlot;
    if (typeof updatedName !== 'string' || !updatedName.trim()) {
      throw new BadRequestException('Name is required');
    }
    if (
      !this.isValidSlot(updatedStartSlot) ||
      !this.isValidSlot(updatedEndSlot)
    ) {
      throw new BadRequestException('Invalid trick slot');
    }

    let updated: Trick | null;
    try {
      updated = await this.repository.update(trickId, {
        name: updatedName,
        startSlot: updatedStartSlot as TrickSlot,
        endSlot: updatedEndSlot as TrickSlot,
      });
    } catch (error) {
      throwStorageException(error);
    }
    if (!updated) throw new NotFoundException('Trick not found');
    return updated;
  }

  async findByIds(trickIds: string[]): Promise<Trick[]> {
    return this.logger.operation('TricksService.findByIds', async () => {
      const uniqueIds = [...new Set(trickIds)];
      const tricks = await this.repository.findByIds(uniqueIds);
      if (tricks.length !== uniqueIds.length) {
        throw new NotFoundException('Trick not found');
      }
      return tricks;
    });
  }

  async exists(trickId: string): Promise<boolean> {
    return Boolean(await this.repository.findById(trickId));
  }

  async delete(trickId: string): Promise<void> {
    let deleted: boolean;
    try {
      deleted = await this.repository.delete(trickId);
    } catch (error) {
      throwStorageException(error);
    }
    if (!deleted) throw new NotFoundException('Trick not found');
  }

  async setProgress(
    userId: string,
    trickId: string,
    status: string,
  ): Promise<UserTrick> {
    if (!(await this.usersService.exists(userId))) {
      throw new NotFoundException('User not found');
    }
    await this.findById(trickId);
    const parsedStatus = this.parseStatus(status);

    try {
      return await this.repository.createUserTrick(
        userId,
        trickId,
        parsedStatus,
      );
    } catch (error) {
      throwStorageException(error);
    }
  }

  async updateProgress(
    userTrickId: string,
    status: string,
  ): Promise<UserTrick> {
    const parsedStatus = this.parseStatus(status);
    const progress = await this.repository.updateUserTrickStatus(
      userTrickId,
      parsedStatus,
    );
    if (!progress) throw new NotFoundException('User trick progress not found');
    return progress;
  }

  async updateProgressByPair(
    userId: string,
    trickId: string,
    status: string,
  ): Promise<UserTrick> {
    const parsedStatus = this.parseStatus(status);
    const progress = await this.repository.updateUserTrickStatusByPair(
      userId,
      trickId,
      parsedStatus,
    );
    if (!progress) throw new NotFoundException('User trick progress not found');
    return progress;
  }

  async getProgress(
    userId: string,
  ): Promise<Array<UserTrick & { trick: Trick }>> {
    return this.logger.operation('TricksService.getProgress', async () => {
      if (!(await this.usersService.exists(userId))) {
        throw new NotFoundException('User not found');
      }

      const progress = await this.repository.findUserTricks(userId);
      const tricks = await this.findByIds(progress.map((item) => item.trickId));
      const byId = new Map(tricks.map((trick) => [trick.trickId, trick]));
      return progress.map((item) => {
        const trick = byId.get(item.trickId);
        if (!trick) throw new NotFoundException('Trick not found');
        return { ...item, trick };
      });
    });
  }

  async getProgressByPair(
    userId: string,
    trickId: string,
  ): Promise<UserTrick & { trick: Trick }> {
    return this.logger.operation(
      'TricksService.getProgressByPair',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        const progress = await this.repository.findUserTrickByPair(
          userId,
          trickId,
        );
        if (!progress) {
          throw new NotFoundException('User trick progress not found');
        }
        return { ...progress, trick: await this.findById(trickId) };
      },
    );
  }

  async getProgressByIdForUser(
    userId: string,
    userTrickId: string,
  ): Promise<UserTrick & { trick: Trick }> {
    return this.logger.operation(
      'TricksService.getProgressByIdForUser',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        const progress = await this.repository.findUserTrickById(userTrickId);
        if (!progress || progress.userId !== userId) {
          throw new NotFoundException('User trick progress not found');
        }
        return { ...progress, trick: await this.findById(progress.trickId) };
      },
    );
  }

  async updateProgressForUserByPair(
    userId: string,
    trickId: string,
    status: string,
  ): Promise<UserTrick> {
    return this.logger.operation(
      'TricksService.updateProgressForUserByPair',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        const progress = await this.repository.updateUserTrickStatusByPair(
          userId,
          trickId,
          this.parseStatus(status),
        );
        if (!progress) {
          throw new NotFoundException('User trick progress not found');
        }
        return progress;
      },
    );
  }

  async updateProgressForUserById(
    userId: string,
    userTrickId: string,
    status: string,
  ): Promise<UserTrick> {
    return this.logger.operation(
      'TricksService.updateProgressForUserById',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        const progress = await this.repository.updateUserTrickStatusForUser(
          userId,
          userTrickId,
          this.parseStatus(status),
        );
        if (!progress) {
          throw new NotFoundException('User trick progress not found');
        }
        return progress;
      },
    );
  }

  async deleteProgressForUserByPair(
    userId: string,
    trickId: string,
  ): Promise<void> {
    return this.logger.operation(
      'TricksService.deleteProgressForUserByPair',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        if (!(await this.repository.deleteUserTrickByPair(userId, trickId))) {
          throw new NotFoundException('User trick progress not found');
        }
      },
    );
  }

  async deleteProgressForUserById(
    userId: string,
    userTrickId: string,
  ): Promise<void> {
    return this.logger.operation(
      'TricksService.deleteProgressForUserById',
      async () => {
        if (!(await this.usersService.exists(userId))) {
          throw new NotFoundException('User not found');
        }
        if (
          !(await this.repository.deleteUserTrickByIdForUser(
            userId,
            userTrickId,
          ))
        ) {
          throw new NotFoundException('User trick progress not found');
        }
      },
    );
  }

  private parseStatus(status: string): TrickLearningStatus {
    if (
      status !== TrickLearningStatus.None &&
      status !== TrickLearningStatus.Learning &&
      status !== TrickLearningStatus.Landed &&
      status !== TrickLearningStatus.Mastered
    ) {
      throw new BadRequestException('Invalid trick learning status');
    }
    return status;
  }

  private isValidSlot(slot: number): boolean {
    return [
      TrickSlot.Slot1,
      TrickSlot.Slot2,
      TrickSlot.Slot3,
      TrickSlot.Slot4,
      TrickSlot.Slot12,
      TrickSlot.Slot13,
      TrickSlot.Slot14,
      TrickSlot.Slot23,
      TrickSlot.Slot24,
      TrickSlot.Slot34,
    ].includes(slot as TrickSlot);
  }
}
