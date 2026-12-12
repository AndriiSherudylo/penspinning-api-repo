import type { Trick } from '../entities/trick.entity.js';
import type {
  TrickLearningStatus,
  UserTrick,
} from '../entities/user-trick.entity.js';

export interface TricksRepository {
  create(trick: Trick): Promise<Trick>;
  delete(id: string): Promise<boolean>;
  findAll(): Promise<Trick[]>;
  findById(id: string): Promise<Trick | null>;
  setUserTrickStatus(
    userId: string,
    trickId: string,
    status: TrickLearningStatus,
  ): Promise<UserTrick>;
  findUserTricks(userId: string): Promise<UserTrick[]>;
}
