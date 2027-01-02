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

type UserTrickWithTrick = UserTrick & { trick: Trick };

@Controller('users/:userId/tricks')
export class UserTricksController {
  constructor(private readonly tricksService: TricksService) {}

  @Post()
  create(
    @Param('userId') userId: string,
    @Body() body: { trick_id?: string; trickId?: string; status?: string },
  ): Promise<UserTrick> {
    return this.tricksService.setProgress(
      userId,
      body.trick_id ?? body.trickId ?? '',
      body.status ?? 'none',
    );
  }

  @Get()
  getAll(@Param('userId') userId: string): Promise<UserTrickWithTrick[]> {
    return this.tricksService.getProgress(userId);
  }

  @Get(':trickId')
  getByTrickId(
    @Param('userId') userId: string,
    @Param('trickId') trickId: string,
  ): Promise<UserTrickWithTrick> {
    return this.tricksService.getProgressByPair(userId, trickId);
  }

  @Patch(':trickId')
  updateByPair(
    @Param('userId') userId: string,
    @Param('trickId') trickId: string,
    @Body() body: { status?: string },
  ): Promise<UserTrick> {
    return this.tricksService.updateProgressForUserByPair(
      userId,
      trickId,
      body.status ?? '',
    );
  }

  @Delete(':trickId')
  deleteByPair(
    @Param('userId') userId: string,
    @Param('trickId') trickId: string,
  ): Promise<void> {
    return this.tricksService.deleteProgressForUserByPair(userId, trickId);
  }
}

@Controller('users/:userId/user-tricks')
export class UserTrickRecordsController {
  constructor(private readonly tricksService: TricksService) {}

  @Get(':userTrickId')
  getById(
    @Param('userId') userId: string,
    @Param('userTrickId') userTrickId: string,
  ): Promise<UserTrickWithTrick> {
    return this.tricksService.getProgressByIdForUser(userId, userTrickId);
  }

  @Patch(':userTrickId')
  updateById(
    @Param('userId') userId: string,
    @Param('userTrickId') userTrickId: string,
    @Body() body: { status?: string },
  ): Promise<UserTrick> {
    return this.tricksService.updateProgressForUserById(
      userId,
      userTrickId,
      body.status ?? '',
    );
  }

  @Delete(':userTrickId')
  deleteById(
    @Param('userId') userId: string,
    @Param('userTrickId') userTrickId: string,
  ): Promise<void> {
    return this.tricksService.deleteProgressForUserById(userId, userTrickId);
  }
}
