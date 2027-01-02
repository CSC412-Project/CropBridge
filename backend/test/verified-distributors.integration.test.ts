import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import { DistributorProfilesService } from '../src/distributors/distributor-profiles.service';
import type { VerifiedDistributorResponse } from '../src/distributors/distributors.util';
import { VerifiedDistributorsController } from '../src/distributors/verified-distributors.controller';

const VERIFIED_FIXTURE: VerifiedDistributorResponse = {
  userId: 'seed-user-distributor-eket',
  businessName: 'Eket Fresh Depot',
  lga: 'Eket',
  coverageLgas: ['Eket', 'Abak'],
  storageCapacity: 'COOL_ROOM',
};

let lastLga: string | undefined;
let listCalls = 0;

const fakeDistributorProfilesService = {
  async listVerified(lga?: string): Promise<VerifiedDistributorResponse[]> {
    listCalls += 1;
    lastLga = lga;
    return [VERIFIED_FIXTURE];
  },
};

const fakeAuthService = {
  async getSession() {
    return null;
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in verified distributors integration test');
  },
};

@Module({
  controllers: [VerifiedDistributorsController],
  providers: [
    { provide: DistributorProfilesService, useValue: fakeDistributorProfilesService },
    { provide: AuthService, useValue: fakeAuthService },
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class VerifiedDistributorsTestModule {}

describe('Verified distributors public HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(VerifiedDistributorsTestModule, {
      bodyParser: false,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    lastLga = undefined;
    listCalls = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/distributors/verified is public and filters by lga', async () => {
    const response = await fetch(`${baseUrl}/api/v1/distributors/verified?lga=Eket`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = (await response.json()) as VerifiedDistributorResponse[] & { data?: unknown };
    expect(Array.isArray(body)).toBe(true);
    expect(body).toEqual([VERIFIED_FIXTURE]);
    expect(body.data).toBeUndefined();
    expect(lastLga).toBe('Eket');
    expect(listCalls).toBe(1);
  });

  test('GET /api/v1/distributors/verified accepts no lga and rejects non-Akwa Ibom lga values', async () => {
    const all = await fetch(`${baseUrl}/api/v1/distributors/verified`);
    expect(all.status).toBe(200);
    expect(lastLga).toBeUndefined();

    const invalid = await fetch(`${baseUrl}/api/v1/distributors/verified?lga=Lagos`);
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(body.issues?.[0].path).toBe('lga');
  });

  test('Swagger documents the public verified distributor directory without session security', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, { get?: { security?: unknown[] } }>;
    };
    const operation = document.paths['/api/v1/distributors/verified']?.get;
    expect(operation).toBeDefined();
    expect(operation?.security).toBeUndefined();
    const serialized = JSON.stringify(operation);
    expect(serialized).not.toContain('phone');
    expect(serialized).not.toContain('email');
    expect(serialized).not.toContain('warehouseAddress');
    expect(serialized).toContain('businessName');
    expect(serialized).toContain('coverageLgas');
  });
});
