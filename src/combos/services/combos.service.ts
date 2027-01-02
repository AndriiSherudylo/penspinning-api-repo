import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CommonLoggerService } from '../../common/services/common-logger.service.js';
import { throwStorageException } from '../../common/storage-exception.js';
import type { Trick } from '../../tricks/entities/trick.entity.js';
import { TricksService } from '../../tricks/services/tricks.service.js';
import type { Combo } from '../entities/combo.entity.js';
import type { ComboTrick } from '../entities/combo-trick.entity.js';
import {
  type ComboIdempotencyInput,
  CombosRepository,
} from '../repositories/combos.repository.js';

export interface ComboIdempotencyRequest {
  key: string;
  body: unknown;
}

type ComboResponse = {
  combo: Combo;
  steps: Array<ComboTrick & { trick: Trick }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function isComboResponse(value: unknown): value is ComboResponse {
  if (
    !isRecord(value) ||
    !isRecord(value.combo) ||
    !Array.isArray(value.steps)
  ) {
    return false;
  }
  if (
    typeof value.combo.comboId !== 'string' ||
    typeof value.combo.name !== 'string'
  ) {
    return false;
  }
  return value.steps.every(
    (step) =>
      isRecord(step) &&
      typeof step.comboTrickId === 'string' &&
      typeof step.comboId === 'string' &&
      typeof step.trickId === 'string' &&
      typeof step.position === 'number' &&
      isRecord(step.trick) &&
      typeof step.trick.trickId === 'string' &&
      typeof step.trick.name === 'string' &&
      typeof step.trick.startSlot === 'number' &&
      typeof step.trick.endSlot === 'number',
  );
}

function parseStoredResponse(responseJson: string): ComboResponse {
  const parsed: unknown = JSON.parse(responseJson);
  if (!isComboResponse(parsed)) {
    throw new Error('Stored combo idempotency response is invalid');
  }
  return parsed;
}

@Injectable()
export class CombosService {
  constructor(
    private readonly repository: CombosRepository,
    private readonly tricksService: TricksService,
    private readonly logger: CommonLoggerService,
  ) {}

  async create(
    comboId: string,
    name: string,
    trickIds: string[],
    idempotency?: ComboIdempotencyRequest,
  ): Promise<ComboResponse> {
    let idempotencyInput: ComboIdempotencyInput | undefined;
    if (idempotency) {
      const key = idempotency.key.trim();
      if (!key) {
        throw new BadRequestException('Idempotency-Key must not be empty');
      }
      const requestHash = createHash('sha256')
        .update(stableSerialize(idempotency.body))
        .digest('hex');
      const existing = await this.repository.findIdempotencyRecord(key);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency key already used with a different request',
          );
        }
        return parseStoredResponse(existing.responseJson);
      }
      idempotencyInput = {
        key,
        requestHash,
        responseJson: '',
      };
    }

    if (
      typeof comboId !== 'string' ||
      typeof name !== 'string' ||
      !comboId.trim() ||
      !name.trim()
    ) {
      throw new BadRequestException('ComboID and name are required');
    }
    if (!Array.isArray(trickIds) || !trickIds.length) {
      throw new BadRequestException('Combo steps cannot be empty');
    }
    if (trickIds.some((id) => typeof id !== 'string' || !id.trim())) {
      throw new BadRequestException('Invalid trick ID');
    }
    const existing = await this.repository.findById(comboId);
    if (existing) throw new ConflictException('Combo already exists');

    const tricks = await this.tricksService.findByIds(trickIds);
    const tricksById = new Map(tricks.map((trick) => [trick.trickId, trick]));

    if (idempotencyInput) {
      const response: ComboResponse = {
        combo: { comboId, name },
        steps: trickIds.map((trickId, index) => {
          const trick = tricksById.get(trickId);
          if (!trick) throw new NotFoundException('Trick not found');
          return {
            comboTrickId: `combo-trick-${comboId}-${index + 1}`,
            comboId,
            trickId,
            position: index + 1,
            trick,
          };
        }),
      };
      idempotencyInput.responseJson = JSON.stringify(response);
      try {
        const responseJson = await this.logger.operation(
          'CombosService.create',
          () =>
            this.repository.createIdempotent(
              { comboId, name },
              trickIds.map((trickId, index) => ({
                trickId,
                position: index + 1,
              })),
              idempotencyInput,
            ),
        );
        return parseStoredResponse(responseJson);
      } catch (error) {
        throwStorageException(error);
      }
    }

    let combo: Combo;
    try {
      combo = await this.logger.operation('CombosService.create', () =>
        this.repository.create(
          { comboId, name },
          trickIds.map((trickId, index) => ({
            trickId,
            position: index + 1,
          })),
        ),
      );
    } catch (error) {
      throwStorageException(error);
    }
    const details = await this.repository.findById(combo.comboId);
    if (!details) throw new NotFoundException('Combo not found');

    return {
      combo,
      steps: details.steps.map((step) => {
        const trick = tricksById.get(step.trickId);
        if (!trick) throw new NotFoundException('Trick not found');
        return { ...step, trick };
      }),
    };
  }

  async createSteps(
    comboId: string,
    name: string,
    steps: Array<{ trick_id?: string; trickId?: string; position?: number }>,
    idempotency?: ComboIdempotencyRequest,
  ): Promise<{ combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }> {
    if (
      !Array.isArray(steps) ||
      !steps.length ||
      steps.some((step) => !step || typeof step !== 'object')
    ) {
      throw new BadRequestException('Combo steps cannot be empty');
    }

    const positions = steps.map((step) => step.position);
    if (
      positions.some(
        (position) =>
          typeof position !== 'number' ||
          !Number.isInteger(position) ||
          position < 1,
      )
    ) {
      throw new BadRequestException(
        'Combo positions must be positive integers',
      );
    }
    if (new Set(positions).size !== positions.length) {
      throw new ConflictException('Duplicate combo step position');
    }
    const expectedPositions = Array.from(
      { length: steps.length },
      (_, index) => index + 1,
    );
    if (
      positions
        .filter((position): position is number => position !== undefined)
        .sort((left, right) => left - right)
        .join(',') !== expectedPositions.join(',')
    ) {
      throw new BadRequestException(
        'Combo positions must be unique and sequential from 1',
      );
    }

    const sortedSteps = [...steps].sort(
      (left, right) => (left.position ?? 0) - (right.position ?? 0),
    );
    const trickIds = sortedSteps.map(
      (step) => step.trick_id ?? step.trickId ?? '',
    );

    return this.create(comboId, name, trickIds, idempotency);
  }

  async addStep(
    comboId: string,
    trickId: string,
    position?: number,
  ): Promise<ComboTrick & { trick: Trick }> {
    return this.logger.operation('CombosService.addStep', async () => {
      const details = await this.repository.findById(comboId);
      if (!details) throw new NotFoundException('Combo not found');
      if (typeof trickId !== 'string' || !trickId.trim()) {
        throw new BadRequestException('Invalid trick ID');
      }
      const nextPosition = position ?? details.steps.length + 1;
      if (
        !Number.isInteger(nextPosition) ||
        nextPosition < 1 ||
        nextPosition > details.steps.length + 1
      ) {
        throw new BadRequestException(
          'Combo positions must be sequential from 1',
        );
      }
      if (details.steps.some((step) => step.position === nextPosition)) {
        throw new ConflictException('Duplicate combo step position');
      }
      const trick = await this.tricksService.findById(trickId);
      try {
        const step = await this.repository.addStep(
          comboId,
          trickId,
          nextPosition,
        );
        return { ...step, trick };
      } catch (error) {
        throwStorageException(error);
      }
    });
  }

  async updateStep(
    comboId: string,
    comboTrickId: string,
    trickId: string | undefined,
    position: number | undefined,
  ): Promise<ComboTrick & { trick: Trick }> {
    return this.logger.operation('CombosService.updateStep', async () => {
      const details = await this.repository.findById(comboId);
      if (!details) throw new NotFoundException('Combo not found');
      const current = details.steps.find(
        (step) => step.comboTrickId === comboTrickId,
      );
      if (!current) throw new NotFoundException('Combo step not found');
      if (trickId === undefined && position === undefined) {
        throw new BadRequestException('Combo step update is empty');
      }
      if (
        trickId !== undefined &&
        (typeof trickId !== 'string' || !trickId.trim())
      ) {
        throw new BadRequestException('Invalid trick ID');
      }
      if (
        position !== undefined &&
        (!Number.isInteger(position) ||
          position < 1 ||
          position > details.steps.length)
      ) {
        throw new BadRequestException(
          'Combo positions must be between 1 and the number of steps',
        );
      }
      const trick = await this.tricksService.findById(
        trickId ?? current.trickId,
      );
      try {
        const updated = await this.repository.updateStep(
          comboId,
          comboTrickId,
          trickId,
          position,
        );
        if (!updated) throw new NotFoundException('Combo step not found');
        return { ...updated, trick };
      } catch (error) {
        throwStorageException(error);
      }
    });
  }

  async findAll(): Promise<Combo[]> {
    return this.repository.findAll();
  }

  async findById(comboId: string): Promise<{
    combo: Combo;
    steps: Array<ComboTrick & { trick: Trick }>;
  }> {
    return this.logger.operation('CombosService.findById', async () => {
      const details = await this.repository.findById(comboId);
      if (!details) throw new NotFoundException('Combo not found');

      const sortedSteps = [...details.steps].sort(
        (left, right) => left.position - right.position,
      );
      const ids = [...new Set(sortedSteps.map((step) => step.trickId))];
      const tricks = await this.tricksService.findByIds(ids);
      const byId = new Map(tricks.map((trick) => [trick.trickId, trick]));
      const steps = sortedSteps.map((step) => {
        const trick = byId.get(step.trickId);
        if (!trick) throw new NotFoundException('Trick not found');
        return { ...step, trick };
      });
      return { combo: details.combo, steps };
    });
  }

  async delete(comboId: string): Promise<void> {
    const deleted = await this.repository.delete(comboId);
    if (!deleted) throw new NotFoundException('Combo not found');
  }
}
