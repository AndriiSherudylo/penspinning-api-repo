import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { Trick } from '../../tricks/entities/trick.entity.js';
import type { Combo } from '../entities/combo.entity.js';
import type { ComboTrick } from '../entities/combo-trick.entity.js';
import { CombosService } from '../services/combos.service.js';

type ComboCreateBody = {
  combo_id?: string;
  comboId?: string;
  name?: string;
  trick_ids?: string[];
  trickIds?: string[];
  steps?: Array<{ trick_id?: string; trickId?: string; position?: number }>;
};

@Controller('combos')
export class CombosController {
  constructor(private readonly combosService: CombosService) {}

  @Post()
  create(
    @Body() body: ComboCreateBody,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<{ combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }> {
    const comboId = body.combo_id ?? body.comboId ?? '';
    const name = body.name ?? '';
    const idempotency =
      idempotencyKey === undefined ? undefined : { key: idempotencyKey, body };

    if (body.steps !== undefined) {
      return this.combosService.createSteps(
        comboId,
        name,
        body.steps,
        idempotency,
      );
    }

    return this.combosService.create(
      comboId,
      name,
      body.trick_ids ?? body.trickIds ?? [],
      idempotency,
    );
  }

  @Get()
  findAll(): Promise<Combo[]> {
    return this.combosService.findAll();
  }

  @Get(':comboId')
  findById(
    @Param('comboId') comboId: string,
  ): Promise<{ combo: Combo; steps: Array<ComboTrick & { trick: Trick }> }> {
    return this.combosService.findById(comboId);
  }

  @Delete(':comboId')
  delete(@Param('comboId') comboId: string): Promise<void> {
    return this.combosService.delete(comboId);
  }

  @Post(':comboId/steps')
  addStep(
    @Param('comboId') comboId: string,
    @Body() body: { trick_id?: string; trickId?: string; position?: number },
  ): Promise<ComboTrick & { trick: Trick }> {
    return this.combosService.addStep(
      comboId,
      body.trick_id ?? body.trickId ?? '',
      body.position,
    );
  }

  @Patch(':comboId/steps/:comboTrickId')
  updateStep(
    @Param('comboId') comboId: string,
    @Param('comboTrickId') comboTrickId: string,
    @Body() body: { trick_id?: string; trickId?: string; position?: number },
  ): Promise<ComboTrick & { trick: Trick }> {
    return this.combosService.updateStep(
      comboId,
      comboTrickId,
      body.trick_id ?? body.trickId,
      body.position,
    );
  }
}
