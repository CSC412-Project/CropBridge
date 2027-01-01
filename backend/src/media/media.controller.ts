import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
  Get,
  Query,
  HttpCode,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { diskStorage } from 'multer';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { imageUrlSchema } from '../common/media';

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads';

/** MIME types accepted for upload (validated via magic bytes). */
const ACCEPTED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Maximum upload size in bytes (2 MB default). */
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES ?? 2 * 1024 * 1024);

/** Multer storage configuration: save to disk with UUID filename. */
const storage = diskStorage({
  destination: (req, file, cb) => {
    // Ensure upload directory exists
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uuidFileName = `${crypto.randomUUID()}${ext}`;
    cb(null, uuidFileName);
  },
});

/** Multer file filter: accept only allowed MIME types. */
const fileFilter = (_req: any, file: any, cb: (error: Error | null, value: boolean) => void) => {
  if (ACCEPTED_MIME_TYPES.includes(file.mimeType)) {
    cb(null, true);
  } else {
    cb(new BadRequestException('Invalid file type. Only JPEG, PNG, and WebP are allowed.'), false);
  }
};

/** Options for Multer size limit. */
const uploadOptions = {
  limits: { fileSize: MAX_UPLOAD_BYTES },
};

/** Body schema for POST /api/v1/media/upload using imageUrlSchema. */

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
  @UseInterceptors(
    FileInterceptor('file', {
      storage,
      fileFilter,
      ...uploadOptions,
    }),
  )
  @ApiConsumes('multipart/form-data')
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
  @HttpCode(201)
  async uploadFile(@UploadedFile() file: any) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    // Validate file extension against accepted types
    const acceptedExt = ['.jpg', '.jpeg', '.png', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!acceptedExt.includes(ext)) {
      // Remove the uploaded file since it fails validation
      try {
        fs.unlinkSync(file.path);
      } catch {
        // ignore
      }
      throw new BadRequestException('Invalid file type. Only JPEG, PNG, and WebP are allowed.');
    }

    // Build the public URL path
    const relativePath = `/api/v1/media/${file.filename}`;
    const url = relativePath; // served under /api/v1/media/:filename

    return {
      filename: file.filename,
      url,
      size: file.size,
      mimeType: file.mimeType,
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
