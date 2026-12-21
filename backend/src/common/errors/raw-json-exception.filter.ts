import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';

interface HttpResponseLike {
  status(code: number): { json(body: unknown): unknown };
}

const ERROR_NAMES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
};

function errorNameForStatus(status: number): string {
  return ERROR_NAMES[status] ?? 'Error';
}

export interface RawJsonErrorBody {
  statusCode: number;
  error: string;
  message: unknown;
  issues?: unknown;
  [key: string]: unknown;
}

export function buildErrorBody(exception: unknown): {
  statusCode: number;
  body: RawJsonErrorBody;
  isServerError: boolean;
} {
  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    const response = exception.getResponse();

    if (typeof response === 'string') {
      return {
        statusCode,
        isServerError: statusCode >= 500,
        body: {
          statusCode,
          error: errorNameForStatus(statusCode),
          message: response,
        },
      };
    }

    if (typeof response === 'object' && response !== null) {
      const details = response as Record<string, unknown>;
      const body: RawJsonErrorBody = {
        ...details,
        statusCode: typeof details.statusCode === 'number' ? details.statusCode : statusCode,
        error: typeof details.error === 'string' ? details.error : errorNameForStatus(statusCode),
        message: details.message ?? errorNameForStatus(statusCode),
      };
      if (!Array.isArray(details.issues)) {
        delete body.issues;
      }
      return { statusCode, isServerError: statusCode >= 500, body };
    }

    return {
      statusCode,
      isServerError: statusCode >= 500,
      body: {
        statusCode,
        error: errorNameForStatus(statusCode),
        message: errorNameForStatus(statusCode),
      },
    };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    isServerError: true,
    body: {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Internal server error',
    },
  };
}

/**
 * Global exception filter that always emits raw JSON error bodies
 * (`{ statusCode, error, message, issues? }`) — never a wrapper envelope.
 */
@Catch()
export class RawJsonExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(RawJsonExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponseLike>();
    const { statusCode, body, isServerError } = buildErrorBody(exception);

    if (isServerError) {
      this.logger.error(
        exception instanceof Error ? exception.message : 'Unhandled server error',
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(statusCode).json(body);
  }
}
