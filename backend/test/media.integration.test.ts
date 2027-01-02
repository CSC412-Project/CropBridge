import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Module,
  type INestApplication,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { NestFactory } from '@nestjs/core';
import { MediaController, resolveMaxUploadBytes } from '../src/media/media.controller';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { configureApp } from '../src/app.setup';

let activeUser: PublicUser | null;
const fakeAuthService = {
  async getSession() {
    if (!activeUser) return null;
    return {
      user: activeUser,
      session: {
        id: 'media-session',
        userId: activeUser.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in media integration test');
  },
};

@Module({
  controllers: [MediaController],
  providers: [
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class MediaTestModule {}

function mediaUser(): PublicUser {
  return {
    id: 'media-user',
    name: 'Media User',
    email: 'media@cropbridge.test',
    emailVerified: false,
    image: null,
    role: 'CUSTOMER',
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function uploadForm(data: Uint8Array, mimeType: string, filename: string): FormData {
  const form = new FormData();
  form.set('file', new Blob([data], { type: mimeType }), filename);
  return form;
}

describe('Media upload hardening', () => {
  let app: INestApplication;
  let baseUrl: string;
  let uploadDir: string;
  const previousUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'cropbridge-media-test-'));
    process.env.UPLOAD_DIR = uploadDir;
    app = await NestFactory.create(MediaTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (previousUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = previousUploadDir;
    }
  });

  test('requires an authenticated user before processing multipart uploads', async () => {
    activeUser = null;
    const response = await fetch(`${baseUrl}/api/v1/media/upload`, {
      method: 'POST',
      body: new FormData(),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  test('rejects spoofed MIME types and invalid image signatures', async () => {
    activeUser = mediaUser();
    const spoofedMime = await fetch(`${baseUrl}/api/v1/media/upload`, {
      method: 'POST',
      body: uploadForm(new Uint8Array([0xff, 0xd8, 0xff]), 'text/plain', 'image.jpg'),
    });
    expect(spoofedMime.status).toBe(400);

    const invalidBytes = await fetch(`${baseUrl}/api/v1/media/upload`, {
      method: 'POST',
      body: uploadForm(new Uint8Array([1, 2, 3, 4]), 'image/jpeg', 'image.jpg'),
    });
    expect(invalidBytes.status).toBe(400);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  test('sniffs verified contents and saves under a UUID filename with the verified extension', async () => {
    activeUser = mediaUser();
    const validImages = [
      { signature: [0xff, 0xd8, 0xff], mimeType: 'image/jpeg', extension: 'jpg' },
      {
        signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        mimeType: 'image/png',
        extension: 'png',
      },
      {
        signature: [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')],
        mimeType: 'image/webp',
        extension: 'webp',
      },
    ] as const;
    const filenames: string[] = [];

    for (const image of validImages) {
      const response = await fetch(`${baseUrl}/api/v1/media/upload`, {
        method: 'POST',
        body: uploadForm(new Uint8Array(image.signature), image.mimeType, 'untrusted.svg'),
      });
      expect(response.status).toBe(201);
      const body = (await response.json()) as { filename: string; mimeType: string };
      expect(body.filename).toMatch(new RegExp(`^[0-9a-f-]{36}\\.${image.extension}$`));
      expect(body.mimeType).toBe(image.mimeType);
      filenames.push(body.filename);
    }

    expect((await readdir(uploadDir)).sort()).toEqual(filenames.sort());
  });

  test('rejects files exceeding the configured upload limit', async () => {
    activeUser = mediaUser();
    const response = await fetch(`${baseUrl}/api/v1/media/upload`, {
      method: 'POST',
      body: uploadForm(new Uint8Array(2 * 1024 * 1024 + 1), 'image/jpeg', 'large.jpg'),
    });
    expect(response.status).toBe(413);
  });

  test('falls back to the default size for invalid MAX_UPLOAD_BYTES values', () => {
    for (const value of ['0', '-1', '1.5', 'not-a-number']) {
      expect(resolveMaxUploadBytes(value)).toBe(2 * 1024 * 1024);
    }
    expect(resolveMaxUploadBytes('1024')).toBe(1024);
  });
});
