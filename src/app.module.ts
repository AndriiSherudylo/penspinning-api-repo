import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ComboGeneratorModule } from './combo-generator/combo-generator.module.js';
import { CombosModule } from './combos/combos.module.js';
import { TricksModule } from './tricks/tricks.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [UsersModule, TricksModule, CombosModule, ComboGeneratorModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
