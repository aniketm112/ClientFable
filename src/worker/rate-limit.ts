import type { MiddlewareHandler } from 'hono'

import type { AppContext } from './env'

type Bucket = { count: number; resetAt: number }

// Best-effort per-isolate limiter. It is not a replacement for Cloudflare WAF
// or a Durable Object counter, but it stops accidental loops and trivial abuse
// without writing to D1.
const buckets = new Map<string, Bucket>()

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfter: number }

export function consumeRateLimit(key: string, limit: number, windowMs: number, at = Date.now()): RateLimitResult {
  const current = buckets.get(key)
  if (!current || current.resetAt <= at) {
    buckets.set(key, { count: 1, resetAt: at + windowMs })
    if (buckets.size > 10_000) {
      for (const [entry, bucket] of buckets) if (bucket.resetAt <= at) buckets.delete(entry)
    }
    return { allowed: true }
  }
  if (current.count >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - at) / 1000)) }
  current.count += 1
  return { allowed: true }
}

export function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  )
}

export function rateLimit(options: { bucket: string; limit: number; windowMs?: number }): MiddlewareHandler<AppContext> {
  const windowMs = options.windowMs ?? 60_000
  return async (c, next) => {
    // Meta retries webhooks in bursts and authenticates with a signature.
    if (c.req.path === '/api/whatsapp/webhook') return next()
    const result = consumeRateLimit(`${options.bucket}|${clientIp(c.req.raw)}`, options.limit, windowMs)
    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfter))
      return c.json({ error: 'rate_limited', message: 'Too many requests. Please wait and try again.' }, 429)
    }
    await next()
  }
}
