import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
  Get,
  Query,
  HttpCode,
  BadRequestException,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiConsumes,
  ApiBody,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { AuthGuard } from '../auth/guards/auth.guard';
import { imageUrlSchema } from '../common/media';

function getUploadDir(): string {
  return process.env.UPLOAD_DIR ?? './uploads';
}

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
} as const;

/** Maximum upload size in bytes (2 MB default). */
export function resolveMaxUploadBytes(value = process.env.MAX_UPLOAD_BYTES): number {
  const parsed = Number(value);
  return value !== undefined && Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : 2 * 1024 * 1024;
}

const MAX_UPLOAD_BYTES = resolveMaxUploadBytes();

interface UploadedImageFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** Multer file filter is a preliminary check; file contents are checked after buffering. */
const fileFilter = (
  _req: unknown,
  file: Pick<UploadedImageFile, 'mimetype'>,
  cb: (error: Error | null, value: boolean) => void,
) => {
  if (Object.hasOwn(MIME_EXTENSIONS, file.mimetype)) {
    cb(null, true);
  } else {
    cb(new BadRequestException('Invalid file type. Only JPEG, PNG, and WebP are allowed.'), false);
  }
};

/** Options for Multer size limit. */
const uploadOptions = {
  storage: memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
};

function detectImageMimeType(buffer: Buffer): keyof typeof MIME_EXTENSIONS | undefined {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return undefined;
}

@Controller('media')
@ApiTags('media')
export class MediaController {
  /**
   * Upload a media file (multipart/form-data).
   * Validates MIME type, magic bytes, and maximum file size.
   * Saves file to UPLOAD_DIR with a UUID filename.
   * Returns the public URL path for the uploaded file.
   */
  @Post('upload')
  @UseGuards(AuthGuard)
  @UseInterceptors(FileInterceptor('file', { ...uploadOptions, fileFilter }))
  @ApiConsumes('multipart/form-data')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Upload a media file (multipart/form-data)' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
      required: ['file'],
    },
  })
  @ApiOkResponse({
    description: 'File uploaded successfully with public URL',
    schema: {
      type: 'object',
      properties: {
        filename: {
          type: 'string',
          example: 'a1b2c3d4-e5f6-7g8h-9i10-jk1l-mn1o-pq1rstuvwxyz.jpg',
        },
        url: {
          type: 'string',
          format: 'uri',
          example: '/api/v1/media/a1b2c3d4-e5f6-7g8h-9i10-jk1l-mn1o-pq1rstuvwxyz.jpg',
        },
        size: {
          type: 'integer',
          example: 123456,
        },
        mimeType: {
          type: 'string',
          example: 'image/jpeg',
        },
      },
      required: ['filename', 'url', 'size', 'mimeType'],
    },
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @HttpCode(201)
  async uploadFile(@UploadedFile() file: UploadedImageFile | undefined) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    const verifiedMimeType = detectImageMimeType(file.buffer);
    if (!verifiedMimeType || file.mimetype !== verifiedMimeType) {
      throw new BadRequestException('Invalid file type. Only JPEG, PNG, and WebP are allowed.');
    }

    const filename = `${randomUUID()}${MIME_EXTENSIONS[verifiedMimeType]}`;
    const uploadDir = getUploadDir();
    await mkdir(uploadDir, { recursive: true });
    await writeFile(path.join(uploadDir, filename), file.buffer, { flag: 'wx' });
    const url = `/api/v1/media/${filename}`;

    return {
      filename,
      url,
      size: file.size,
      mimeType: verifiedMimeType,
    };
  }

  /**
   * Validate an image URL string.
   * Returns whether the URL is valid per the shared imageUrlSchema.
   */
  @Get('validate')
  @ApiOperation({ summary: 'Validate an image URL' })
  @ApiOkResponse({
    description: 'Raw JSON indicating if the URL is valid',
    schema: {
      type: 'object',
      properties: {
        valid: { type: 'boolean', example: true },
        url: { type: 'string', example: '/images/crops/afang.jpg' },
      },
      required: ['valid', 'url'],
    },
  })
  async validateImageUrl(@Query('url') url: string) {
    const result = imageUrlSchema.safeParse(url);
    return {
      valid: result.success,
      url,
    };
  }
}
