import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
  ) {}

  async create(
    trickId: string,
    name: string,
    startSlot: number,
    endSlot: number,
  ): Promise<Trick> {
    if (!trickId.trim() || !name.trim()) {
      throw new BadRequestException('TrickID and name are required');
    }
    if (!this.isValidSlot(startSlot) || !this.isValidSlot(endSlot)) {
      throw new BadRequestException('Invalid trick slot');
    }
    if (await this.repository.findById(trickId)) {
      throw new ConflictException('Trick already exists');
    }

    return this.repository.create({
      trickId,
      name,
      startSlot: startSlot as TrickSlot,
      endSlot: endSlot as TrickSlot,
    });
  }

  findAll(): Promise<Trick[]> {
    return this.repository.findAll();
  }

  async findById(trickId: string): Promise<Trick> {
    const trick = await this.repository.findById(trickId);
    if (!trick) throw new NotFoundException('Trick not found');
    return trick;
  }

  async exists(trickId: string): Promise<boolean> {
    return Boolean(await this.repository.findById(trickId));
  }

  async delete(trickId: string): Promise<void> {
    const deleted = await this.repository.delete(trickId);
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

    return this.repository.createUserTrick(userId, trickId, parsedStatus);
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
    if (!(await this.usersService.exists(userId))) {
      throw new NotFoundException('User not found');
    }

    const progress = await this.repository.findUserTricks(userId);
    return Promise.all(
      progress.map(async (item) => ({
        ...item,
        trick: await this.findById(item.trickId),
      })),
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
