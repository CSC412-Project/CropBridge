import { describe, expect, test } from 'bun:test';
import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { ZodError } from 'zod';
import { z } from 'zod';
import {
  buildErrorBody,
  RawJsonExceptionFilter,
} from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationException } from '../src/common/validation/zod-validation.pipe';

interface CapturedResponse {
  statusCode: number;
  body: unknown;
}

function createMockHost(): { host: ArgumentsHost; captured: CapturedResponse } {
  const captured: CapturedResponse = { statusCode: 0, body: undefined };
  const response = {
    status(code: number) {
      captured.statusCode = code;
      return {
        json(body: unknown) {
          captured.body = body;
          return body;
        },
      };
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({}),
    }),
  } as unknown as ArgumentsHost;
  return { host, captured };
}

describe('RawJsonExceptionFilter', () => {
  const filter = new RawJsonExceptionFilter();

  test('emits 400 raw JSON with issues for ZodValidationException', () => {
    const result = z.object({ lga: z.enum(['Uyo']) }).safeParse({ lga: 'Lagos' });
    expect(result.success).toBe(false);
    const exception = new ZodValidationException((result as { error: ZodError }).error);
    const { host, captured } = createMockHost();

    filter.catch(exception, host);

    expect(captured.statusCode).toBe(400);
    expect(captured.body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
    });
    const body = captured.body as { issues: Array<{ path: string }> };
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0].path).toBe('lga');
    expect(Object.keys(captured.body as object).sort()).toEqual([
      'error',
      'issues',
      'message',
      'statusCode',
    ]);
  });

  test('normalizes HttpException responses without wrapping in an envelope', () => {
    const { host, captured } = createMockHost();
    filter.catch(new NotFoundException('Batch not found'), host);

    expect(captured.statusCode).toBe(404);
    expect(captured.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Batch not found',
    });
  });

  test('keeps custom HttpException detail fields and status codes', () => {
    const { host, captured } = createMockHost();
    filter.catch(new ConflictException({ message: 'Insufficient stock', batchId: 'abc' }), host);

    expect(captured.statusCode).toBe(409);
    expect(captured.body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Insufficient stock',
      batchId: 'abc',
    });
  });

  test('maps string HttpException responses', () => {
    const { host, captured } = createMockHost();
    filter.catch(new BadRequestException('Bad LGA'), host);

    expect(captured.statusCode).toBe(400);
    expect(captured.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Bad LGA',
    });
  });

  test('hides internal error details behind generic 500 JSON', () => {
    const { host, captured } = createMockHost();
    filter.catch(new Error('database exploded with secret'), host);

    expect(captured.statusCode).toBe(500);
    expect(captured.body).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
  });

  test('buildErrorBody classifies server errors', () => {
    expect(buildErrorBody(new Error('boom')).isServerError).toBe(true);
    expect(buildErrorBody(new BadRequestException('bad')).isServerError).toBe(false);
  });
});
