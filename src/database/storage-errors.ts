export class StorageConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageConflictError';
  }
}

export class StorageReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageReferenceError';
  }
}

export function isSqliteConstraint(
  error: unknown,
  ...codes: number[]
): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 'ERR_SQLITE_ERROR' &&
    'errcode' in error &&
    typeof error.errcode === 'number' &&
    codes.includes(error.errcode)
  );
}
