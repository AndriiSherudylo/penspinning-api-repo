import { randomUUID } from 'node:crypto';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { BusinessProcessContextStore } from '../context/business-process-context.js';

@Injectable()
export class BusinessProcessInterceptor implements NestInterceptor {
  constructor(private readonly contextStore: BusinessProcessContextStore) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const httpContext = context.switchToHttp();
    const request = httpContext.getRequest<Request>();
    const response = httpContext.getResponse<Response>();
    const headerValue = request.headers['x-business-process-id'];
    const businessProcessId =
      typeof headerValue === 'string' && headerValue.trim().length > 0
        ? headerValue.trim()
        : randomUUID();

    response.setHeader('x-business-process-id', businessProcessId);

    return this.contextStore.run({ businessProcessId }, () =>
      next.handle(),
    ) as Observable<unknown>;
  }
}
