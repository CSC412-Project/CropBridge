import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  ForbiddenException,
  Module,
  NotFoundException,
  type INestApplication,
} from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import type { CreateTemperatureLogInput } from '../src/batches/temperature-log.schemas';
import { BatchesController } from '../src/batches/batches.controller';
import { BatchesService } from '../src/batches/batches.service';
import {
  TemperatureLogsService,
  type TemperatureLogActor,
} from '../src/batches/temperature-logs.service';
import type { TemperatureLogResponse } from '../src/batches/temperature-logs.util';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';

const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const MISSING_BATCH_ID = '20000000-0000-4000-8000-000000000999';
const OWNER_ID = 'seed-user-farmer-uyo';
const OTHER_FARMER_ID = 'seed-user-farmer-ikot-ekpene';
const PARTICIPANT_ID = 'seed-user-distributor-eket';
const ADMIN_ID = 'seed-user-admin';

function makeUser(role: PublicUser['role'], id = `user-${role.toLowerCase()}`): PublicUser {
  return {
    id,
    name: 'Emeka Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
    updatedAt: new Date('2027-01-01T00:00:00.000Z'),
  };
}

const LOG_FIXTURE: TemperatureLogResponse = {
  id: '50000000-0000-4000-8000-000000000001',
  batchId: BATCH_ID,
  recordedBy: OWNER_ID,
  recordedTempC: 32.5,
  storageCondition: 'AMBIENT',
  temperatureBreach: true,
  note: 'Market stall became hot',
  recordedAt: new Date('2027-01-02T10:00:00.000Z'),
  createdAt: new Date('2027-01-02T10:00:00.000Z'),
  safeTempMinC: 15,
  safeTempMaxC: 30,
};

let activeUser: PublicUser | null = makeUser('FARMER', OWNER_ID);
let lastCreate:
  | {
      batchId: string;
      actor: TemperatureLogActor;
      input: CreateTemperatureLogInput;
    }
  | undefined;
let lastList: { batchId: string; actor: TemperatureLogActor } | undefined;

function canAccess(actor: TemperatureLogActor): boolean {
  return (
    actor.role === 'ADMIN' ||
    actor.id === OWNER_ID ||
    (actor.role === 'DISTRIBUTOR' && actor.id === PARTICIPANT_ID)
  );
}

const fakeTemperatureLogsService = {
  async create(
    batchId: string,
    actor: TemperatureLogActor,
    input: CreateTemperatureLogInput,
  ): Promise<TemperatureLogResponse> {
    lastCreate = { batchId, actor, input };
    if (batchId === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    if (!canAccess(actor)) {
      throw new ForbiddenException('Only the batch owner or an ADMIN may record temperature logs');
    }
    return {
      ...LOG_FIXTURE,
      batchId,
      recordedBy: actor.id,
      recordedTempC: input.recordedTempC,
      storageCondition: input.storageCondition,
      temperatureBreach: input.recordedTempC < 15 || input.recordedTempC > 30,
      note: input.note ?? null,
    };
  },
  async list(batchId: string, actor: TemperatureLogActor): Promise<TemperatureLogResponse[]> {
    lastList = { batchId, actor };
    if (batchId === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    if (!canAccess(actor)) {
      throw new ForbiddenException(
        'Only the batch owner, an order participant, or an ADMIN may view temperature logs',
      );
    }
    return [{ ...LOG_FIXTURE, batchId }];
  },
};

const fakeBatchesService = {};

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
        expiresAt: new Date('2027-02-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in temperature logs integration test');
  },
};

@Module({
  controllers: [BatchesController],
  providers: [
    { provide: BatchesService, useValue: fakeBatchesService },
    { provide: TemperatureLogsService, useValue: fakeTemperatureLogsService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class TemperatureLogsTestModule {}

describe('Batch temperature logs HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(TemperatureLogsTestModule, {
      bodyParser: false,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('FARMER', OWNER_ID);
    lastCreate = undefined;
    lastList = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  test('POST /api/v1/batches/:id/temperature-logs records a breach for the owner', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=farmer' },
      body: JSON.stringify({
        recordedTempC: 35,
        storageCondition: 'AMBIENT',
        note: 'Hot afternoon',
      }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as TemperatureLogResponse & { data?: unknown };
    expect(body.batchId).toBe(BATCH_ID);
    expect(body.recordedTempC).toBe(35);
    expect(body.temperatureBreach).toBe(true);
    expect(body.safeTempMinC).toBe(15);
    expect(body.safeTempMaxC).toBe(30);
    expect(body.data).toBeUndefined();
    expect(lastCreate).toMatchObject({
      batchId: BATCH_ID,
      actor: { id: OWNER_ID, role: 'FARMER' },
      input: { recordedTempC: 35, storageCondition: 'AMBIENT', note: 'Hot afternoon' },
    });
  });

  test('POST allows ADMIN but rejects other farmers, customers and anonymous callers', async () => {
    activeUser = makeUser('ADMIN', ADMIN_ID);
    const adminResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=admin' },
      body: JSON.stringify({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
    });
    expect(adminResponse.status).toBe(201);

    activeUser = makeUser('FARMER', OTHER_FARMER_ID);
    const otherResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=farmer2' },
      body: JSON.stringify({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
    });
    expect(otherResponse.status).toBe(403);
    expect(((await otherResponse.json()) as Record<string, unknown>).error).toBe('Forbidden');

    activeUser = makeUser('CUSTOMER');
    const customerResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=customer' },
      body: JSON.stringify({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
    });
    expect(customerResponse.status).toBe(403);

    activeUser = null;
    const anonymousResponse = await fetch(
      `${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
      },
    );
    expect(anonymousResponse.status).toBe(401);
  });

  test('POST validates payloads and returns raw JSON 400 / 404', async () => {
    const invalidResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=farmer' },
      body: JSON.stringify({ recordedTempC: 200, storageCondition: 'FREEZER' }),
    });
    expect(invalidResponse.status).toBe(400);
    const invalidBody = (await invalidResponse.json()) as {
      error?: string;
      issues?: unknown[];
    };
    expect(invalidBody.error).toBe('Bad Request');
    expect(invalidBody.issues?.length).toBeGreaterThan(0);
    expect(lastCreate).toBeUndefined();

    const missingResponse = await fetch(
      `${baseUrl}/api/v1/batches/${MISSING_BATCH_ID}/temperature-logs`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'session=farmer' },
        body: JSON.stringify({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
      },
    );
    expect(missingResponse.status).toBe(404);
  });

  test('GET /api/v1/batches/:id/temperature-logs allows owner, participant and ADMIN', async () => {
    const ownerResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      headers: { cookie: 'session=farmer' },
    });
    expect(ownerResponse.status).toBe(200);
    const ownerBody = (await ownerResponse.json()) as TemperatureLogResponse[];
    expect(ownerBody).toHaveLength(1);
    expect(ownerBody[0]?.batchId).toBe(BATCH_ID);
    expect(lastList).toMatchObject({
      batchId: BATCH_ID,
      actor: { id: OWNER_ID, role: 'FARMER' },
    });

    activeUser = makeUser('DISTRIBUTOR', PARTICIPANT_ID);
    const participantResponse = await fetch(
      `${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`,
      { headers: { cookie: 'session=distributor' } },
    );
    expect(participantResponse.status).toBe(200);

    activeUser = makeUser('ADMIN', ADMIN_ID);
    const adminResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`, {
      headers: { cookie: 'session=admin' },
    });
    expect(adminResponse.status).toBe(200);

    activeUser = makeUser('DISTRIBUTOR', 'other-distributor');
    const forbiddenResponse = await fetch(
      `${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`,
      { headers: { cookie: 'session=other' } },
    );
    expect(forbiddenResponse.status).toBe(403);

    activeUser = null;
    const anonymousResponse = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}/temperature-logs`);
    expect(anonymousResponse.status).toBe(401);
  });
});
