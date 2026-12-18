import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  StorageConflictError,
  StorageReferenceError,
} from '../database/storage-errors.js';

export function throwStorageException(error: unknown): never {
  if (error instanceof StorageConflictError) {
    throw new ConflictException(error.message);
  }
  if (error instanceof StorageReferenceError) {
    throw new NotFoundException(error.message);
  }
  throw error;
}
