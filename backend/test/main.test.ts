import { describe, expect, test } from 'bun:test';
import { resolvePort } from '../src/main';

describe('resolvePort', () => {
  test('defaults to 3000 when PORT is undefined or blank', () => {
    expect(resolvePort(undefined)).toBe(3000);
    expect(resolvePort('')).toBe(3000);
    expect(resolvePort('   ')).toBe(3000);
  });

  test('accepts valid port numbers', () => {
    expect(resolvePort('3000')).toBe(3000);
    expect(resolvePort('65535')).toBe(65535);
  });

  test('rejects invalid port values', () => {
    for (const value of ['0', '-1', '65536', 'abc', '3000.5']) {
      expect(() => resolvePort(value)).toThrow(/Invalid PORT/);
    }
  });
});
