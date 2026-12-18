import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export interface BusinessProcessContext {
  businessProcessId: string;
}

export class BusinessProcessContextStore {
  private readonly storage = new AsyncLocalStorage<BusinessProcessContext>();

  run<T>(context: BusinessProcessContext, callback: () => T): T {
    return this.storage.run(context, callback);
  }

  getBusinessProcessId(): string | undefined {
    return this.storage.getStore()?.businessProcessId;
  }

  runWithFallback<T>(callback: () => T): T {
    if (this.storage.getStore()) return callback();
    return this.run({ businessProcessId: `system-${randomUUID()}` }, callback);
  }
}

export function resolveBusinessProcessId(header: unknown): string {
  if (typeof header === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(header)) {
    return header;
  }
  return randomUUID();
}
