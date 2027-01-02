import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { User } from '../entities/user.entity.js';
import { UsersService } from '../services/users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  create(
    @Body() body: { user_id?: string; userId?: string; name?: string },
  ): Promise<User> {
    return this.usersService.create(
      body.user_id ?? body.userId ?? '',
      body.name ?? '',
    );
  }

  @Get(':userId')
  findById(@Param('userId') userId: string): Promise<User> {
    return this.usersService.findById(userId);
  }

  @Get(':userId/exists')
  async exists(@Param('userId') userId: string): Promise<{ exists: boolean }> {
    return { exists: await this.usersService.exists(userId) };
  }

  @Patch(':userId')
  updateName(
    @Param('userId') userId: string,
    @Body() body: { name?: string },
  ): Promise<User> {
    return this.usersService.updateName(userId, body.name ?? '');
  }

  @Delete(':userId')
  delete(@Param('userId') userId: string): Promise<void> {
    return this.usersService.delete(userId);
  }
}
