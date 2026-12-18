import type { SQLOutputValue } from 'node:sqlite';

type Row = Record<string, SQLOutputValue>;

export function readString(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== 'string') throw new Error('Invalid SQLite row');
  return value;
}

export function readNumber(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== 'number') throw new Error('Invalid SQLite row');
  return value;
}
