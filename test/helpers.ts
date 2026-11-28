import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');

export function fixture(name: string): string {
  return path.join(ROOT, 'test', 'fixtures', name);
}

export function repoFile(...parts: string[]): string {
  return path.join(ROOT, ...parts);
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}
