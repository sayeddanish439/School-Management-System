import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

export function parseBody<T extends z.ZodTypeAny>(
  schema: T,
  body: unknown,
  res: Response,
): z.infer<T> | null {
  const result = schema.safeParse(body);
  if (!result.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
    return null;
  }
  return result.data;
}

export function handleRouteError(res: Response, error: unknown, fallbackMessage: string): void {
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

export function parsePagination(query: Request['query']): {
  page: number;
  pageSize: number;
  offset: number;
  search: string;
} {
  const page = Math.max(1, Number(query['page']) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query['pageSize']) || 25));
  const offset = (page - 1) * pageSize;
  const search = String(query['search'] ?? '').trim().toLowerCase();
  return { page, pageSize, offset, search };
}

export function parsePositiveInt(raw: string | undefined): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

// Lightweight in-memory rate limiter suitable for single-instance deployment
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(windowMs = 60_000, maxRequests = 240) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    next();
  };
}
