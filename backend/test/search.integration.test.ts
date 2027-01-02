import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import { SearchController } from '../src/search/search.controller';
import type { SearchQuery } from '../src/search/search.schemas';
import { SearchService } from '../src/search/search.service';
import type { UnifiedSearchResponse } from '../src/search/search.util';

describe('GET /api/v1/search HTTP integration', () => {
  let app: INestApplication;
  let baseUrl: string;
  let lastQuery: SearchQuery | undefined;

  const mockResponse: UnifiedSearchResponse = {
    query: 'afang',
    page: 1,
    limit: 20,
    productsTotal: 0,
    batchesTotal: 0,
    products: [],
    batches: [],
  };

  @Module({
    controllers: [SearchController],
    providers: [
      {
        provide: SearchService,
        useValue: {
          search: async (query: SearchQuery) => {
            lastQuery = query;
            return {
              ...mockResponse,
              query: query.q ?? null,
              page: query.page,
              limit: query.limit,
            };
          },
        },
      },
      {
        provide: AuthService,
        useValue: {
          handleNodeRequest: async () => {
            throw new Error('not used in search integration test');
          },
        },
      },
      { provide: APP_PIPE, useValue: new ZodValidationPipe() },
      { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
    ],
  })
  class TestSearchModule {}

  beforeAll(async () => {
    app = await NestFactory.create(TestSearchModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('returns raw paginated JSON payload without envelope', async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/search?q=afang&type=all&heritage=true&lga=Uyo&inSeasonNow=true&minPrice=500&maxPrice=4000&page=1&limit=10`,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      query: 'afang',
      page: 1,
      limit: 10,
      productsTotal: 0,
      batchesTotal: 0,
      products: [],
      batches: [],
    });
    expect(body.success).toBeUndefined();
    expect(body.data).toBeUndefined();
    expect(lastQuery?.lga).toBe('Uyo');
    expect(lastQuery?.heritage).toBe(true);
    expect(lastQuery?.inSeasonNow).toBe(true);
    expect(lastQuery?.minPrice).toBe(500);
    expect(lastQuery?.maxPrice).toBe(4000);
  });

  test('rejects invalid LGA and invalid price range with 400 raw JSON', async () => {
    const badLga = await fetch(`${baseUrl}/api/v1/search?lga=Abuja`);
    expect(badLga.status).toBe(400);
    const badLgaBody = (await badLga.json()) as Record<string, unknown>;
    expect(badLgaBody.statusCode).toBe(400);

    const badRange = await fetch(`${baseUrl}/api/v1/search?minPrice=5000&maxPrice=1000`);
    expect(badRange.status).toBe(400);
  });
});
