import { Injectable } from '@nestjs/common';
import { type Trick, TrickSlot } from '../entities/trick.entity.js';
import type {
  TrickLearningStatus,
  UserTrick,
} from '../entities/user-trick.entity.js';

@Injectable()
export class TricksRepository {
  private readonly tricks = new Map<string, Trick>([
    [
      'trick-1',
      {
        trickId: 'trick-1',
        name: 'Thumb Around',
        startSlot: TrickSlot.Slot12,
        endSlot: TrickSlot.Slot12,
      },
    ],
    [
      'trick-2',
      {
        trickId: 'trick-2',
        name: 'Finger Pass',
        startSlot: TrickSlot.Slot12,
        endSlot: TrickSlot.Slot23,
      },
    ],
    [
      'trick-3',
      {
        trickId: 'trick-3',
        name: 'Sonic',
        startSlot: TrickSlot.Slot23,
        endSlot: TrickSlot.Slot34,
      },
    ],
    [
      'trick-4',
      {
        trickId: 'trick-4',
        name: 'Infinity',
        startSlot: TrickSlot.Slot34,
        endSlot: TrickSlot.Slot12,
      },
    ],
  ]);

  private readonly userTricks = new Map<string, UserTrick>();

  async create(trick: Trick): Promise<Trick> {
    const created = { ...trick };
    this.tricks.set(created.trickId, created);
    return created;
  }

  async delete(trickId: string): Promise<boolean> {
    for (const [key, progress] of this.userTricks) {
      if (progress.trickId === trickId) this.userTricks.delete(key);
    }
    return this.tricks.delete(trickId);
  }

  async findAll(): Promise<Trick[]> {
    return [...this.tricks.values()];
  }

  async findById(trickId: string): Promise<Trick | null> {
    return this.tricks.get(trickId) ?? null;
  }

  async setUserTrickStatus(
    userId: string,
    trickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick> {
    const key = `${userId}:${trickId}`;
    const existing = this.userTricks.get(key);
    const progress: UserTrick = {
      userTrickId:
        existing?.userTrickId ?? `progress-${this.userTricks.size + 1}`,
      userId,
      trickId,
      status,
    };
    this.userTricks.set(key, progress);
    return progress;
  }

  async findUserTricks(userId: string): Promise<UserTrick[]> {
    return [...this.userTricks.values()].filter(
      (item) => item.userId === userId,
    );
  }

  async findUserTrickById(userTrickId: string): Promise<UserTrick | null> {
    return (
      [...this.userTricks.values()].find(
        (item) => item.userTrickId === userTrickId,
      ) ?? null
    );
  }

  async updateUserTrickStatus(
    userTrickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick | null> {
    const progress = await this.findUserTrickById(userTrickId);
    if (!progress) return null;

    const updated = { ...progress, status };
    this.userTricks.set(`${progress.userId}:${progress.trickId}`, updated);
    return updated;
  }
}
