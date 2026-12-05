import { createHash, randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext } from '@playwright/test'

import { PASSWORD, registerAccount, rest } from './utils'

/** Week 11 hardening: failed sign-ins and reset emails are limited per address. */

const WRONG = 'Wr0ng!Password'
const LOCKED = 'Too many failed sign-in attempts. Please wait 15 minutes and try again.'
const RESET_OK = { message: 'If that email address has an account, a reset link is on its way.' }

function login(request: APIRequestContext, email: string, password: string) {
  return request.post('/api/auth/login', { data: { email, password } })
}

async function fail(request: APIRequestContext, email: string, times: number) {
  for (let i = 0; i < times; i++) {
    expect((await login(request, email, WRONG)).status()).toBe(401)
  }
}

test.describe('sign-in attempts', () => {
  test('five failures lock the account, even against the right password', async ({ request }) => {
    const { email } = await registerAccount(request)
    await fail(request, email, 5)

    const locked = await login(request, email, PASSWORD)
    expect(locked.status()).toBe(429)
    expect(await locked.json()).toEqual({ error: LOCKED })
  })

  test('the lock is per account', async ({ request }) => {
    const locked = await registerAccount(request)
    const other = await registerAccount(request)
    await fail(request, locked.email, 5)

    expect((await login(request, other.email, PASSWORD)).status()).toBe(200)
  })

  test('a successful sign-in clears earlier failures', async ({ request }) => {
    const { email } = await registerAccount(request)
    await fail(request, email, 4)
    expect((await login(request, email, PASSWORD)).status()).toBe(200)

    await fail(request, email, 4)
    expect((await login(request, email, PASSWORD)).status()).toBe(200)
  })

  test('an address without an account is limited the same way', async ({ request }) => {
    const email = `nobody-${randomUUID()}@example.com`
    await fail(request, email, 5)

    expect((await login(request, email, WRONG)).status()).toBe(429)
  })
})

test.describe('password reset emails', () => {
  test('stop after three an hour, with the same answer every time', async ({ request }) => {
    const { email } = await registerAccount(request)

    for (let i = 0; i < 4; i++) {
      const response = await request.post('/api/auth/request-password-reset', { data: { email } })
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual(RESET_OK)
    }

    // Supabase throttles repeat emails itself, so count what the limiter let through instead.
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
    test.skip(serviceKey === '', 'needs the local service role key')
    const keyHash = createHash('sha256').update(email.toLowerCase()).digest('hex')
    const hits = await request.get(
      rest('auth_rate_limits', `bucket=eq.password_reset&key_hash=eq.${keyHash}&select=id`),
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
    )
    expect(await hits.json()).toHaveLength(3)
  })

  test('the limit table is closed to users', async ({ request }) => {
    const { session } = await registerAccount(request)
    const response = await request.get(rest('auth_rate_limits', 'select=*'), {
      headers: {
        apikey: process.env.VITE_SUPABASE_ANON_KEY ?? '',
        Authorization: `Bearer ${session.accessToken}`,
      },
    })

    expect(response.status()).toBe(403)
  })
})
