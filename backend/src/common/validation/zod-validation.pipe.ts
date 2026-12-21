import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import type { ZodError, ZodType } from 'zod';

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

function isZodSchema(value: unknown): value is ZodType {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { safeParse?: unknown };
  return typeof candidate.safeParse === 'function';
}

export function mapZodIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
    code: issue.code,
  }));
}

export class ZodValidationException extends BadRequestException {
  readonly issues: ValidationIssue[];

  constructor(error: ZodError, message = 'Validation failed') {
    const issues = mapZodIssues(error);
    super({ statusCode: 400, error: 'Bad Request', message, issues });
    this.issues = issues;
  }
}

/**
 * Extract a Zod schema attached to a DTO class metatype, e.g.:
 *   class CreateThingDto { static readonly zodSchema = z.object({...}); }
 * Also supports `static schema` for convenience.
 */
function schemaFromMetatype(metatype: unknown): ZodType | undefined {
  if (typeof metatype !== 'function') {
    return undefined;
  }
  const candidate = metatype as { zodSchema?: unknown; schema?: unknown };
  if (isZodSchema(candidate.zodSchema)) {
    return candidate.zodSchema;
  }
  if (isZodSchema(candidate.schema)) {
    return candidate.schema;
  }
  return undefined;
}

/**
 * Validates values against a Zod schema. Can be used explicitly:
 *   @Body(new ZodValidationPipe(createBatchSchema)) body: CreateBatchInput
 * or registered globally (APP_PIPE) to validate parameters whose metatype
 * exposes a static `zodSchema` / `schema`.
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform<unknown, unknown> {
  constructor(private readonly schema?: ZodType) {}

  transform(value: unknown, metadata?: ArgumentMetadata): unknown {
    const schema = this.schema ?? schemaFromMetatype(metadata?.metatype);

    if (!schema) {
      return value;
    }

    const result = schema.safeParse(value);
    if (!result.success) {
      throw new ZodValidationException(result.error);
    }

    return result.data;
  }
}
