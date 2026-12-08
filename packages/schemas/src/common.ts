import { z } from 'zod';

export const schemaVersionSchema = z.literal(1);

export const isoDateTimeSchema = z.string().datetime({ offset: true });

export const effectiveDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD required');

export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, '64-char lowercase SHA-256 hex required');

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().min(1),
    retryable: z.boolean(),
  }),
});

export const pageRequestSchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100),
});
