import { AsyncLocalStorage } from 'node:async_hooks';

export interface BusinessProcessContext {
  businessProcessId: string;
}

export class BusinessProcessContextStore {
  private readonly storage = new AsyncLocalStorage<BusinessProcessContext>();

  run(context: BusinessProcessContext, callback: () => unknown): unknown {
    return this.storage.run(context, callback);
  }

  getBusinessProcessId(): string | undefined {
    return this.storage.getStore()?.businessProcessId;
  }
}
