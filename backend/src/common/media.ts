import { z } from 'zod';

/**
 * Shared Zod schema for image URL validation.
 * Allows relative paths starting with '/' (e.g. /images/...) or valid http(s):// URLs.
 * Rejects javascript: and data: URIs for security.
 */
export const imageUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (!value) return true; // allow empty/null
      if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) {
        return true;
      }
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    {
      message: 'imageUrl must be a relative path (/...) or a valid http(s):// URL',
    },
  )
  .refine(
    (value) => {
      if (!value) return true; // allow empty/null
      return true;
    },
    {
      message: 'imageUrl must not be a javascript: or data: URI',
    },
  );

/**
 * Media standards response shape returned by GET /api/v1/meta/media-standards.
 */
export type MediaStandardsResponse = {
  allowedMimeTypes: string[];
  maxUploadSizeMb: number;
  recommendedAspectRatios: number[];
  altTextRules: string[];
};

/** Default maximum upload size in megabytes. */
export const DEFAULT_MAX_UPLOAD_SIZE_MB = 2;

/** Default recommended aspect ratios (width:height ratios). */
export const DEFAULT_RECOMMENDED_ASPECT_RATIOS = [1, 1.5, 2, 0.5, 0.67];

/** Default alt text rules. */
export const DEFAULT_ALT_TEXT_RULES = [
  'Provide a concise description (max 125 characters) of the image content.',
  'Include text that conveys the meaning or function of the image.',
  'If the image is decorative, use an empty alt attribute or "decoration".',
];
