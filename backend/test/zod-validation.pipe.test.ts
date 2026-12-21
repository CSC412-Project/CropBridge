import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
  mapZodIssues,
  ZodValidationException,
  ZodValidationPipe,
} from '../src/common/validation/zod-validation.pipe';

const createItemSchema = z.object({
  name: z.string().min(2),
  lga: z.enum(['Uyo', 'Abak']),
  quantity: z.number().int().positive(),
});

describe('ZodValidationPipe', () => {
  test('returns parsed data for valid input and strips unknown keys', () => {
    const pipe = new ZodValidationPipe(createItemSchema);
    const parsed = pipe.transform({
      name: 'Waterleaf',
      lga: 'Uyo',
      quantity: 5,
      extra: 'ignored',
    });

    expect(parsed).toEqual({ name: 'Waterleaf', lga: 'Uyo', quantity: 5 });
  });

  test('throws ZodValidationException with 400 and issue details on invalid input', () => {
    const pipe = new ZodValidationPipe(createItemSchema);

    try {
      pipe.transform({ name: 'A', lga: 'Lagos', quantity: -1 });
      throw new Error('Expected pipe to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ZodValidationException);
      const exception = error as ZodValidationException;
      expect(exception.getStatus()).toBe(400);
      expect(exception.issues.length).toBe(3);
      expect(exception.getResponse()).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
      });
      const response = exception.getResponse() as { issues: unknown[] };
      expect(response.issues).toHaveLength(3);
    }
  });

  test('passes through untouched when no schema is configured and metatype has none', () => {
    const pipe = new ZodValidationPipe();
    const value = { anything: true };
    expect(pipe.transform(value, { type: 'body', metatype: Object })).toBe(value);
  });

  test('uses static zodSchema on DTO classes for global validation', () => {
    class CreateItemDto {
      static readonly zodSchema = createItemSchema;
    }

    const pipe = new ZodValidationPipe();
    expect(
      pipe.transform(
        { name: 'Okra', lga: 'Abak', quantity: 2 },
        { type: 'body', metatype: CreateItemDto },
      ),
    ).toEqual({ name: 'Okra', lga: 'Abak', quantity: 2 });

    expect(() =>
      pipe.transform(
        { name: 'X', lga: 'Abak', quantity: 1 },
        { type: 'body', metatype: CreateItemDto },
      ),
    ).toThrow(ZodValidationException);
  });

  test('supports static schema alias on DTO classes', () => {
    class CreateItemDto {
      static readonly schema = createItemSchema;
    }

    const pipe = new ZodValidationPipe();
    expect(
      pipe.transform(
        { name: 'Okra', lga: 'Abak', quantity: 2 },
        { type: 'body', metatype: CreateItemDto },
      ),
    ).toEqual({ name: 'Okra', lga: 'Abak', quantity: 2 });
  });
});

describe('mapZodIssues', () => {
  test('maps issues to path, message and code', () => {
    const result = createItemSchema.safeParse({ name: 1, lga: 'Uyo', quantity: 1 });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issues = mapZodIssues(result.error);
      expect(issues).toHaveLength(1);
      expect(issues[0].path).toBe('name');
      expect(typeof issues[0].message).toBe('string');
      expect(typeof issues[0].code).toBe('string');
    }
  });
});
