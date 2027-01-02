import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { Trick } from '../entities/trick.entity.js';
import type { UserTrick } from '../entities/user-trick.entity.js';
import { TricksService } from '../services/tricks.service.js';

@Controller('tricks')
export class TricksController {
  constructor(private readonly tricksService: TricksService) {}

  @Post()
  create(
    @Body()
    body: {
      trick_id?: string;
      trickId?: string;
      name?: string;
      start_slot?: number;
      startSlot?: number;
      end_slot?: number;
      endSlot?: number;
    },
  ): Promise<Trick> {
    return this.tricksService.create(
      body.trick_id ?? body.trickId ?? '',
      body.name ?? '',
      body.start_slot ?? body.startSlot ?? -1,
      body.end_slot ?? body.endSlot ?? -1,
    );
  }

  @Get()
  findAll(): Promise<Trick[]> {
    return this.tricksService.findAll();
  }

  @Get(':trickId')
  findById(@Param('trickId') trickId: string): Promise<Trick> {
    return this.tricksService.findById(trickId);
  }

  @Delete(':trickId')
  delete(@Param('trickId') trickId: string): Promise<void> {
    return this.tricksService.delete(trickId);
  }

  @Post(':trickId/progress')
  setProgress(
    @Param('trickId') trickId: string,
    @Body() body: { user_id?: string; userId?: string; status?: string },
  ): Promise<UserTrick> {
    return this.tricksService.setProgress(
      body.user_id ?? body.userId ?? '',
      trickId,
      body.status ?? 'none',
    );
  }

  @Patch('progress/:userTrickId')
  updateProgress(
    @Param('userTrickId') userTrickId: string,
    @Body() body: { status?: string },
  ): Promise<UserTrick> {
    return this.tricksService.updateProgress(userTrickId, body.status ?? '');
  }

  @Patch('progress')
  updateProgressByPair(
    @Body() body: {
      user_id?: string;
      userId?: string;
      trick_id?: string;
      trickId?: string;
      status?: string;
    },
  ): Promise<UserTrick> {
    return this.tricksService.updateProgressByPair(
      body.user_id ?? body.userId ?? '',
      body.trick_id ?? body.trickId ?? '',
      body.status ?? '',
    );
  }

  @Get('users/:userId/progress')
  getProgress(
    @Param('userId') userId: string,
  ): Promise<Array<UserTrick & { trick: Trick }>> {
    return this.tricksService.getProgress(userId);
  }

  @Patch(':trickId')
  update(
    @Param('trickId') trickId: string,
    @Body()
    body: {
      name?: string;
      start_slot?: number;
      startSlot?: number;
      end_slot?: number;
      endSlot?: number;
    },
  ): Promise<Trick> {
    return this.tricksService.update(
      trickId,
      body.name,
      body.start_slot ?? body.startSlot,
      body.end_slot ?? body.endSlot,
    );
  }
}
