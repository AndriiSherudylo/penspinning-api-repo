import { Injectable, Logger } from '@nestjs/common';
import { BusinessProcessContextStore } from '../context/business-process-context.js';

@Injectable()
export class CommonLoggerService {
  private readonly logger = new Logger('Application');

  constructor(private readonly contextStore: BusinessProcessContextStore) {}

  log(message: string): void {
    this.logger.log(this.withContext(message));
  }

  error(message: string, trace?: string): void {
    this.logger.error(this.withContext(message), trace);
  }

  warn(message: string): void {
    this.logger.warn(this.withContext(message));
  }

  async operation<T>(name: string, callback: () => Promise<T>): Promise<T> {
    return this.contextStore.runWithFallback(async () => {
      this.log(`${name} started`);
      try {
        const result = await callback();
        this.log(`${name} succeeded`);
        return result;
      } catch (error) {
        this.warn(`${name} failed`);
        throw error;
      }
    });
  }

  private withContext(message: string): string {
    const businessProcessId =
      this.contextStore.getBusinessProcessId() ?? 'unassigned';

    return `[businessProcessId=${businessProcessId}] ${message}`;
  }
}
