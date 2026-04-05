/**
 * In-memory IP-based rate limiter.
 * 20 calls per IP per 24-hour rolling window.
 *
 * Note: In-memory means limits reset on cold starts/deployments.
 * Suitable for rate-limiting without external infrastructure.
 */

// Advisory limit — resets on Vercel cold starts and redeployments
const MAX_CALLS = 20
const WINDOW_MS = 24 * 60 * 60 * 1000 // 24 hours

interface RateLimitEntry {
  count: number
  resetAt: number
}

// Module-level map persists across requests within the same serverless instance
const store = new Map<string, RateLimitEntry>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: number
}

/**
 * Extract IP from Next.js request headers.
 * Handles x-forwarded-for (Vercel/proxy) and falls back to "unknown".
 */
export function extractIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  return 'unknown'
}

/**
 * Check and increment rate limit for an IP.
 * Returns { allowed, remaining, resetAt }.
 */
export function checkRateLimit(ip: string): RateLimitResult {
  const now = Date.now()
  const entry = store.get(ip)

  if (!entry || now >= entry.resetAt) {
    // New window
    const resetAt = now + WINDOW_MS
    store.set(ip, { count: 1, resetAt })
    return { allowed: true, remaining: MAX_CALLS - 1, resetAt }
  }

  if (entry.count >= MAX_CALLS) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt }
  }

  entry.count++
  return {
    allowed: true,
    remaining: MAX_CALLS - entry.count,
    resetAt: entry.resetAt,
  }
}
