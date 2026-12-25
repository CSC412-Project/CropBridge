import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildErrorBody } from '../common/errors/raw-json-exception.filter';
import { isAuthRequestPath } from './auth.paths';
import type { AuthService } from './auth.service';

type NextFunction = (error?: unknown) => void;

/**
 * Hand raw `/api/v1/auth/*` requests to Better Auth's Node handler. The route
 * bypasses Nest's JSON parser so email/password sign-up/sign-in work intact.
 */
export function createAuthMiddleware(authService: AuthService) {
  return (req: IncomingMessage, res: ServerResponse, next: NextFunction): void => {
    if (!isAuthRequestPath(req.url)) {
      next();
      return;
    }

    void authService.handleNodeRequest(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const { statusCode, body } = buildErrorBody(error);
      res.statusCode = statusCode;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(body));
    });
  };
}
