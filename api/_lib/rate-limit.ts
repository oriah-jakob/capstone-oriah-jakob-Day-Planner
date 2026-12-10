import { createHash } from 'node:crypto'

import { createServiceClient } from './supabase.ts'

export type RateLimitBucket = 'login_failure' | 'password_reset'

export const RATE_LIMITS: Record<RateLimitBucket, { limit: number; windowMinutes: number }> = {
  login_failure: { limit: 5, windowMinutes: 15 },
  password_reset: { limit: 3, windowMinutes: 60 },
}

/** Counted per email address, whether or not an account exists, so the limit reveals nothing. */
export function rateLimitKey(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
}

/** Fails open: a limiter that cannot reach the database must not lock everyone out. */
export async function isRateLimited(bucket: RateLimitBucket, key: string): Promise<boolean> {
  const client = createServiceClient()
  if (!client) return false

  const { limit, windowMinutes } = RATE_LIMITS[bucket]
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()
  const { count, error } = await client
    .from('auth_rate_limits')
    .select('id', { count: 'exact', head: true })
    .eq('bucket', bucket)
    .eq('key_hash', key)
    .gt('hit_at', since)

  if (error) {
    console.error(`[rate-limit] could not count ${bucket}: ${error.message}`)
    return false
  }
  return (count ?? 0) >= limit
}

export async function recordRateLimitHit(bucket: RateLimitBucket, key: string): Promise<void> {
  const { error } =
    (await createServiceClient()?.from('auth_rate_limits').insert({ bucket, key_hash: key })) ?? {}
  if (error) console.error(`[rate-limit] could not record ${bucket}: ${error.message}`)
}

export async function clearRateLimit(bucket: RateLimitBucket, key: string): Promise<void> {
  const { error } =
    (await createServiceClient()
      ?.from('auth_rate_limits')
      .delete()
      .eq('bucket', bucket)
      .eq('key_hash', key)) ?? {}
  if (error) console.error(`[rate-limit] could not clear ${bucket}: ${error.message}`)
}
