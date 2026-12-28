import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  BusinessProcessContextStore,
  resolveBusinessProcessId,
} from '../context/business-process-context.js';
import { CommonLoggerService } from '../services/common-logger.service.js';

const safeClientMessages = new Set([
  'UserID and name are required',
  'User already exists',
  'User not found',
  'Name is required',
  'TrickID and name are required',
  'Invalid trick slot',
  'Invalid trick ID',
  'Trick already exists',
  'Trick not found',
  'Trick is used by a combo',
  'Referenced user or trick not found',
  'User trick progress not found',
  'User trick progress already exists',
  'Invalid trick learning status',
  'Progress for this user and trick already exists',
  'ComboID and name are required',
  'ComboID must be a string',
  'Combo steps cannot be empty',
  'Combo already exists',
  'Combo step already exists',
  'Combo not found',
  'Combo step not found',
  'Combo step update is empty',
  'Combo or trick not found',
  'Combo positions must be positive integers',
  'Duplicate combo step position',
  'Combo positions must be unique and sequential from 1',
  'Combo positions must be sequential from 1',
  'Combo positions must be between 1 and the number of steps',
  'Idempotency-Key must not be empty',
  'Idempotency key already used with a different request',
  'Length must be a positive integer',
  'No tricks available for generation',
  'Unable to build a compatible combo for the requested length',
]);

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: CommonLoggerService,
    private readonly contextStore: BusinessProcessContextStore,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const httpContext = host.switchToHttp();
    const request = httpContext.getRequest<Request>();
    const response = httpContext.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const businessProcessId = resolveBusinessProcessId(
      response.getHeader('x-business-process-id') ??
        request.headers['x-business-process-id'],
    );
    response.setHeader('x-business-process-id', businessProcessId);
    this.contextStore.run({ businessProcessId }, () => {
      this.logger.error(`Request failed with status ${status}`);
    });

    const defaultMessage =
      status >= HttpStatus.INTERNAL_SERVER_ERROR
        ? 'Internal server error'
        : (HttpStatus[status] ?? 'Request failed').replaceAll('_', ' ');
    const message =
      status < HttpStatus.INTERNAL_SERVER_ERROR &&
      exception instanceof HttpException &&
      safeClientMessages.has(exception.message)
        ? exception.message
        : defaultMessage;

    response.status(status).json({
      statusCode: status,
      message,
    });
  }
}
