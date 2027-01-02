import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AlertsController } from '../src/alerts/alerts.controller';
import { AlertsService } from '../src/alerts/alerts.service';
import type { ExpiringAlertsResponse } from '../src/alerts/alerts.util';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';

const FARMER_ID = 'seed-user-farmer-uyo';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const CUSTOMER_ID = 'seed-user-customer-abak';

function makeUser(role: PublicUser['role'], id = `user-${role.toLowerCase()}`): PublicUser {
  return {
    id,
    name: 'Emmanuel Akpan',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const ALERT_BATCH = {
  id: '20000000-0000-4000-8000-000000000001',
  productId: '10000000-0000-4000-8000-000000000001',
  productName: 'Afang',
  productLocalName: 'Afang',
  ownerId: FARMER_ID,
  lga: 'Uyo',
  unit: 'bundle',
  quantityAvailable: 10,
  harvestedAt: new Date('2026-12-19T00:00:00.000Z'),
  expiresAt: new Date('2026-12-21T12:00:00.000Z'),
  hoursLeft: 12,
  freshnessStatus: 'EXPIRING_SOON' as const,
  discountPercent: 20,
  unitPriceKobo: 250_000,
  effectiveUnitPriceKobo: 200_000,
  unitPrice: 2500,
  effectiveUnitPrice: 2000,
  currency: 'NGN' as const,
  isBuyable: true,
  freshnessScore: 88,
  spoilageRisk: 'HIGH' as const,
  dispatchPriority: 'URGENT' as const,
  temperatureBreachCount: 0,
};

const EXPIRED_BATCH = {
  ...ALERT_BATCH,
  id: '20000000-0000-4000-8000-000000000002',
  expiresAt: new Date('2026-12-20T00:00:00.000Z'),
  hoursLeft: -6,
  freshnessStatus: 'EXPIRED' as const,
  discountPercent: 0,
  effectiveUnitPriceKobo: 250_000,
  effectiveUnitPrice: 2500,
  isBuyable: false,
};

const ALERTS_FIXTURE: ExpiringAlertsResponse = {
  expiringSoonCount: 1,
  expiredCount: 1,
  temperatureBreachCount: 0,
  expiringSoon: [ALERT_BATCH],
  expired: [EXPIRED_BATCH],
  breachedBatches: [],
};

let activeUser: PublicUser | null = makeUser('FARMER', FARMER_ID);
let lastOwnerId: string | undefined;

const fakeAlertsService = {
  async listExpiring(ownerId: string): Promise<ExpiringAlertsResponse> {
    lastOwnerId = ownerId;
    return ALERTS_FIXTURE;
  },
};

const fakeAuthService = {
  async getSession() {
    if (!activeUser) {
      return null;
    }
    return {
      user: activeUser,
      session: {
        id: 'session-1',
        userId: activeUser.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in alerts integration test');
  },
};

@Module({
  controllers: [AlertsController],
  providers: [
    { provide: AlertsService, useValue: fakeAlertsService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class AlertsTestModule {}

describe('Alerts HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(AlertsTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('FARMER', FARMER_ID);
    lastOwnerId = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/alerts/expiring returns the raw JSON badge payload for a FARMER', async () => {
    const response = await fetch(`${baseUrl}/api/v1/alerts/expiring`, {
      headers: { cookie: 'session=farmer' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as ExpiringAlertsResponse & { data?: unknown };
    expect(body.expiringSoonCount).toBe(1);
    expect(body.expiredCount).toBe(1);
    expect(body.expiringSoon[0]?.id).toBe(ALERT_BATCH.id);
    expect(body.expiringSoon[0]?.freshnessStatus).toBe('EXPIRING_SOON');
    expect(body.expiringSoon[0]?.effectiveUnitPrice).toBe(2000);
    expect(body.expired[0]?.id).toBe(EXPIRED_BATCH.id);
    expect(body.data).toBeUndefined();
    expect(lastOwnerId).toBe(FARMER_ID);
  });

  test('GET /api/v1/alerts/expiring is also available to DISTRIBUTORs', async () => {
    activeUser = makeUser('DISTRIBUTOR', DISTRIBUTOR_ID);
    const response = await fetch(`${baseUrl}/api/v1/alerts/expiring`, {
      headers: { cookie: 'session=distributor' },
    });

    expect(response.status).toBe(200);
    expect(lastOwnerId).toBe(DISTRIBUTOR_ID);
  });

  test('GET /api/v1/alerts/expiring rejects CUSTOMERs with raw JSON 403', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const response = await fetch(`${baseUrl}/api/v1/alerts/expiring`, {
      headers: { cookie: 'session=customer' },
    });

    expect(response.status).toBe(403);
    expect(((await response.json()) as Record<string, unknown>).error).toBe('Forbidden');
    expect(lastOwnerId).toBeUndefined();
  });

  test('GET /api/v1/alerts/expiring requires authentication', async () => {
    activeUser = null;
    const response = await fetch(`${baseUrl}/api/v1/alerts/expiring`);

    expect(response.status).toBe(401);
    expect(((await response.json()) as Record<string, unknown>).error).toBe('Unauthorized');
    expect(lastOwnerId).toBeUndefined();
  });
});
