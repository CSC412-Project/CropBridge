import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { Injectable } from '@nestjs/common';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { DatabaseService } from '../db/database.service';
import type { BetterAuthInstance } from './auth.config';
import { createBetterAuth } from './auth.config';
import type { AuthenticatedSession } from './auth.types';
import { toPublicUser } from './auth.types';

@Injectable()
export class AuthService {
  private authInstance?: BetterAuthInstance;

  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  /**
   * Lazily create Better Auth so importing/booting the app does not require a
   * live database connection or env values until an auth request is served.
   */
  getAuth(): BetterAuthInstance {
    if (!this.authInstance) {
      this.authInstance = createBetterAuth(this.database.db);
    }
    return this.authInstance;
  }

  /** Resolve the current session from incoming Node request headers. */
  async getSession(headers: IncomingHttpHeaders): Promise<AuthenticatedSession | null> {
    const auth = this.getAuth();
    const result = await auth.api.getSession({
      headers: fromNodeHeaders(headers),
    });

    if (!result?.user) {
      return null;
    }

    return {
      user: toPublicUser(result.user),
      session: result.session as AuthenticatedSession['session'],
    };
  }

  /** Forward a raw Node request/response pair to Better Auth's handler. */
  async handleNodeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const handler = toNodeHandler(this.getAuth());
    await handler(req, res);
  }
}
