import { describe, expect, test } from 'bun:test';
import { checkSmokeDependencies } from '../src/smoke-deps';

describe('checkSmokeDependencies', () => {
  test('confirms Zod and pg load without opening a database connection', () => {
    expect(checkSmokeDependencies()).toEqual({ zod: true, pg: true });
  });
});
