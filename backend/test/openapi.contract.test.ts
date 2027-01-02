import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AKWA_IBOM_LGAS } from '../src/common/lgas';

interface OpenApiSchema {
  type?: string;
  format?: string;
  enum?: unknown[];
  nullable?: boolean;
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  required?: string[];
  [key: string]: unknown;
}

interface OpenApiParameter {
  name?: string;
  in?: string;
  schema?: OpenApiSchema;
}

interface OpenApiOperation {
  summary?: string;
  tags?: string[];
  security?: Array<Record<string, string[]>>;
  parameters?: OpenApiParameter[];
  responses?: Record<
    string,
    { description?: string; content?: Record<string, { schema?: OpenApiSchema }> }
  >;
}

interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, OpenApiOperation | OpenApiParameter[]>>;
  components?: {
    securitySchemes?: Record<string, { type?: string; in?: string; name?: string }>;
  };
}

const EXPECTED_OPERATIONS: Record<string, string[]> = {
  '/api/v1/health': ['get'],
  '/api/v1/meta/lgas': ['get'],
  '/api/v1/meta/media-standards': ['get'],
  '/api/v1/media/upload': ['post'],
  '/api/v1/media/validate': ['get'],
  '/api/v1/users/me': ['get', 'patch'],
  '/api/v1/products': ['get'],
  '/api/v1/products/{id}': ['get'],
  '/api/v1/search': ['get'],
  '/api/v1/batches': ['post'],
  '/api/v1/batches/mine': ['get'],
  '/api/v1/batches/wholesale': ['get'],
  '/api/v1/batches/retail': ['get'],
  '/api/v1/batches/{id}': ['get', 'patch'],
  '/api/v1/batches/dispatch-queue': ['get'],
  '/api/v1/batches/{id}/traceability': ['get'],
  '/api/v1/batches/{id}/temperature-logs': ['get', 'post'],
  '/api/v1/farmers/me': ['get'],
  '/api/v1/farmers/profile': ['post', 'patch'],
  '/api/v1/distributors/me': ['get'],
  '/api/v1/distributors/profile': ['post', 'patch'],
  '/api/v1/distributors/verified': ['get'],
  '/api/v1/orders/wholesale': ['post'],
  '/api/v1/orders/retail': ['post'],
  '/api/v1/orders/retail/route': ['post'],
  '/api/v1/orders': ['get'],
  '/api/v1/orders/{id}': ['get'],
  '/api/v1/orders/{id}/status': ['patch'],
  '/api/v1/orders/{id}/tracking': ['get'],
  '/api/v1/procurement/match': ['post'],
  '/api/v1/cart': ['get', 'delete'],
  '/api/v1/cart/items': ['post'],
  '/api/v1/cart/items/{batchId}': ['patch', 'delete'],
  '/api/v1/cart/checkout': ['post'],
  '/api/v1/alerts/expiring': ['get'],
  '/api/v1/admin/verifications': ['get'],
  '/api/v1/admin/farmers/{userId}/verify': ['patch'],
  '/api/v1/admin/distributors/{userId}/verify': ['patch'],
  '/api/v1/admin/users/{userId}/suspend': ['patch'],
  '/api/v1/admin/batches/{id}/flag': ['patch'],
  '/api/v1/admin/audit-logs': ['get'],
};

const PUBLIC_OPERATIONS = new Set([
  'get /api/v1/health',
  'get /api/v1/meta/lgas',
  'get /api/v1/products',
  'get /api/v1/products/{id}',
  'get /api/v1/search',
  'get /api/v1/distributors/verified',
  'get /api/v1/batches/retail',
  'get /api/v1/batches/{id}',
  'get /api/v1/batches/{id}/traceability',
  'get /api/v1/meta/media-standards',
  'get /api/v1/media/validate',
  'post /api/v1/media/upload',
]);

function readExportedDocument(): OpenApiDocument {
  const path = resolve(import.meta.dir, '..', 'openapi.json');
  return JSON.parse(readFileSync(path, 'utf8')) as OpenApiDocument;
}

function operationEntries(
  document: OpenApiDocument,
): Array<{ path: string; method: string; operation: OpenApiOperation }> {
  const entries: Array<{ path: string; method: string; operation: OpenApiOperation }> = [];
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, value] of Object.entries(pathItem)) {
      if (method === 'parameters' || Array.isArray(value)) {
        continue;
      }
      entries.push({ path, method, operation: value });
    }
  }
  return entries;
}

function walkSchemas(node: unknown, visit: (schema: OpenApiSchema) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      walkSchemas(item, visit);
    }
    return;
  }
  if (node === null || typeof node !== 'object') {
    return;
  }

  const record = node as Record<string, unknown>;
  if (record.type !== undefined || record.properties !== undefined || record.items !== undefined) {
    visit(record as OpenApiSchema);
  }
  for (const value of Object.values(record)) {
    walkSchemas(value, visit);
  }
}

describe('OpenAPI contract export (CB-15)', () => {
  const document = readExportedDocument();

  test('document metadata, server prefix and exported operation coverage are complete', () => {
    expect(document.openapi).toMatch(/^3\./);
    expect(document.info.title).toBe('CropBridge API');
    expect(document.info.version).toBe('0.1.0');

    const actual: Record<string, string[]> = {};
    for (const [path, pathItem] of Object.entries(document.paths)) {
      expect(path.startsWith('/api/v1/')).toBe(true);
      actual[path] = Object.entries(pathItem)
        .filter(([method, value]) => method !== 'parameters' && !Array.isArray(value))
        .map(([method]) => method)
        .sort();
    }

    const expected: Record<string, string[]> = {};
    for (const [path, methods] of Object.entries(EXPECTED_OPERATIONS)) {
      expected[path] = [...methods].sort();
    }
    expect(actual).toEqual(expected);
  });

  test('every operation has tags, a summary and raw JSON success response schemas', () => {
    for (const { path, method, operation } of operationEntries(document)) {
      expect(operation.summary?.trim().length ?? 0).toBeGreaterThan(0);
      expect(operation.tags?.length ?? 0).toBeGreaterThan(0);

      const responses = operation.responses ?? {};
      const successCodes = Object.keys(responses).filter((code) => /^2\d\d$/.test(code));
      expect(successCodes.length).toBeGreaterThan(0);
      for (const code of successCodes) {
        const response = responses[code];
        expect(response?.description?.trim().length ?? 0).toBeGreaterThan(0);
        const schema = response?.content?.['application/json']?.schema;
        expect(schema).toBeDefined();
      }

      const label = `${method} ${path}`;
      if (PUBLIC_OPERATIONS.has(label)) {
        expect(operation.security).toBeUndefined();
      } else {
        expect(operation.security?.length ?? 0).toBeGreaterThan(0);
        expect(operation.security?.[0]?.['better-auth.session_token']).toEqual([]);
      }
    }
  });

  test('Better Auth cookie security scheme is declared and referenced consistently', () => {
    const scheme = document.components?.securitySchemes?.['better-auth.session_token'];
    expect(scheme).toBeDefined();
    expect(scheme?.type).toBe('apiKey');
    expect(scheme?.in).toBe('cookie');
    expect(scheme?.name).toBe('better-auth.session_token');
  });

  test('every LGA field and query parameter exposes the canonical 31-LGA enum', () => {
    expect(AKWA_IBOM_LGAS).toHaveLength(31);

    for (const { operation } of operationEntries(document)) {
      for (const parameter of operation.parameters ?? []) {
        if (parameter.name === 'lga') {
          expect(parameter.schema?.enum).toEqual([...AKWA_IBOM_LGAS]);
        }
      }
    }

    let lgaPropertyCount = 0;
    walkSchemas(document.paths, (schema) => {
      const lga = schema.properties?.lga;
      if (lga) {
        lgaPropertyCount += 1;
        expect(lga.enum).toEqual([...AKWA_IBOM_LGAS]);
      }
    });
    expect(lgaPropertyCount).toBeGreaterThan(0);
  });

  test('NGN currency, kobo integers and NGN decimal amounts are represented accurately', () => {
    let currencyPropertyCount = 0;
    let koboPropertyCount = 0;

    walkSchemas(document.paths, (schema) => {
      for (const [name, property] of Object.entries(schema.properties ?? {})) {
        if (name === 'currency') {
          currencyPropertyCount += 1;
          expect(property.enum).toEqual(['NGN']);
        }
        if (name.endsWith('Kobo')) {
          koboPropertyCount += 1;
          expect(property.type).toBe('integer');
        }
        if (
          [
            'unitPrice',
            'effectiveUnitPrice',
            'totalAmount',
            'unitPriceAtPurchase',
            'lineTotal',
          ].includes(name)
        ) {
          expect(property.type).toBe('number');
        }
      }
    });

    expect(currencyPropertyCount).toBeGreaterThan(0);
    expect(koboPropertyCount).toBeGreaterThan(0);
  });

  test('responses are raw JSON schemas without success/data envelopes', () => {
    walkSchemas(document.paths, (schema) => {
      expect(schema.properties?.success).toBeUndefined();
      expect(schema.properties?.data).toBeUndefined();
    });
  });
});

describe('Exported OpenAPI matches live Swagger document', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/docs-json equals backend/openapi.json', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const liveDocument = (await response.json()) as OpenApiDocument;
    expect(liveDocument).toEqual(readExportedDocument());
  });
});
