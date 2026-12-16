import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { BusinessProcessContextStore } from './context/business-process-context.js';
import { VersionController } from './controllers/version.controller.js';
import { GlobalExceptionFilter } from './filters/global-exception.filter.js';
import { BusinessProcessInterceptor } from './interceptors/business-process.interceptor.js';
import { CommonLoggerService } from './services/common-logger.service.js';

@Module({
  controllers: [VersionController],
  providers: [
    BusinessProcessContextStore,
    CommonLoggerService,
    {
      provide: APP_INTERCEPTOR,
      useClass: BusinessProcessInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
  exports: [BusinessProcessContextStore, CommonLoggerService],
})
export class CommonModule {}
