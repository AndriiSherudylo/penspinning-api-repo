import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { CombosService } from '../../combos/services/combos.service.js';
import { TrickSlot } from '../../tricks/entities/trick.entity.js';
import { TricksService } from '../../tricks/services/tricks.service.js';
import { ComboGeneratorService } from './combo-generator.service.js';

describe('ComboGeneratorService', () => {
  it('rejects an empty catalog without saving', async () => {
    const create = vi.fn();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ComboGeneratorService,
        {
          provide: TricksService,
          useValue: { findAll: vi.fn().mockResolvedValue([]) },
        },
        { provide: CombosService, useValue: { create } },
      ],
    }).compile();

    await expect(
      moduleRef.get(ComboGeneratorService).generateAndSave(1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
    await moduleRef.close();
  });

  it('does not save when the catalog cannot produce a complete chain', async () => {
    const tricksService = {
      findAll: vi.fn().mockResolvedValue([
        {
          trickId: 'trick-isolated',
          name: 'Isolated',
          startSlot: TrickSlot.Slot1,
          endSlot: TrickSlot.Slot2,
        },
      ]),
    };
    const combosService = {
      create: vi.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ComboGeneratorService,
        { provide: TricksService, useValue: tricksService },
        { provide: CombosService, useValue: combosService },
      ],
    }).compile();
    const generator = moduleRef.get(ComboGeneratorService);

    await expect(generator.generateAndSave(2)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tricksService.findAll).toHaveBeenCalledOnce();
    expect(combosService.create).not.toHaveBeenCalled();

    await moduleRef.close();
  });
});
