export enum TrickSlot {
  Slot1 = 1,
  Slot2 = 2,
  Slot3 = 3,
  Slot4 = 4,
  Slot12 = 12,
  Slot13 = 13,
  Slot14 = 14,
  Slot23 = 23,
  Slot24 = 24,
  Slot34 = 34,
}

export interface Trick {
  trickId: string;
  name: string;
  startSlot: TrickSlot;
  endSlot: TrickSlot;
}
