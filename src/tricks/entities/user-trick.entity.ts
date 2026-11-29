export enum TrickLearningStatus {
  None = 'none',
  Learning = 'learning',
  Landed = 'landed',
  Mastered = 'mastered',
}

export interface UserTrick {
  id: string;
  userId: string;
  trickId: string;
  status: TrickLearningStatus;
}
