import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import {
  BusinessProcessContextStore,
  resolveBusinessProcessId,
} from '../context/business-process-context.js';

@Injectable()
export class BusinessProcessInterceptor implements NestInterceptor {
  constructor(private readonly contextStore: BusinessProcessContextStore) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const httpContext = context.switchToHttp();
    const request = httpContext.getRequest<Request>();
    const response = httpContext.getResponse<Response>();
    const businessProcessId = resolveBusinessProcessId(
      request.headers['x-business-process-id'],
    );

    response.setHeader('x-business-process-id', businessProcessId);

    return new Observable((subscriber) =>
      this.contextStore.run({ businessProcessId }, () =>
        next.handle().subscribe(subscriber),
      ),
    );
  }
}
