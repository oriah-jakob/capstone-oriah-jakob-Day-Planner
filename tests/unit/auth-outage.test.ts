// @vitest-environment node

import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthUnknownError,
  AuthWeakPasswordError,
} from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ApiRequest, ApiResponse } from '../../api/_lib/http.ts'

const auth = {
  signInWithPassword: vi.fn(),
  refreshSession: vi.fn(),
}

vi.mock('../../api/_lib/supabase.ts', () => ({
  createAnonClient: () => ({ auth }),
  createServiceClient: () => null,
}))
vi.mock('../../api/_lib/audit.ts', () => ({ recordAuditEvent: vi.fn() }))

const { AUTH_UNAVAILABLE, INVALID_CREDENTIALS, isAuthOutage } =
  await import('../../api/_lib/handler.ts')
const { default: login } = await import('../../api/auth/login.ts')
const { default: refresh } = await import('../../api/auth/refresh.ts')

const outage = new AuthRetryableFetchError('fetch failed', 0)

function request(body: unknown, cookie?: string) {
  return { method: 'POST', body, headers: cookie ? { cookie } : {} } as unknown as ApiRequest
}

function response() {
  const headers = new Map<string, unknown>()
  const res = {
    statusCode: 200,
    headersSent: false,
    body: '',
    setHeader: (name: string, value: unknown) => headers.set(name.toLowerCase(), value),
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    end(body?: string) {
      res.body = body ?? ''
      res.headersSent = true
    },
  }
  return { res, headers, json: () => JSON.parse(res.body) as { error: string } }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('isAuthOutage', () => {
  it.each([
    ['a network failure', outage],
    ['a 500 from Supabase Auth', new AuthApiError('Database error', 500, 'unexpected_failure')],
    ['a response that is not JSON', new AuthUnknownError('Bad gateway', {})],
  ])('is true for %s', (_, error) => {
    expect(isAuthOutage(error)).toBe(true)
  })

  it.each([
    [
      'wrong credentials',
      new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
    ],
    [
      'an expired refresh token',
      new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    ],
    ['a weak password', new AuthWeakPasswordError('Weak password', 422, ['length'])],
    ['nothing at all', null],
  ])('is false for %s', (_, error) => {
    expect(isAuthOutage(error)).toBe(false)
  })
})

describe('sign-in during an outage', () => {
  it('answers 503 instead of claiming the password is wrong', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: outage })
    const { res, json } = response()

    await login(
      request({ email: 'ori@example.com', password: 'Str0ng!Pass' }),
      res as unknown as ApiResponse,
    )

    expect(res.statusCode).toBe(503)
    expect(json().error).toBe(AUTH_UNAVAILABLE)
  })

  it('still answers 401 for a wrong password', async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
    })
    const { res, json } = response()

    await login(
      request({ email: 'ori@example.com', password: 'Wr0ng!Pass' }),
      res as unknown as ApiResponse,
    )

    expect(res.statusCode).toBe(401)
    expect(json().error).toBe(INVALID_CREDENTIALS)
  })
})

describe('session refresh during an outage', () => {
  it('keeps the refresh cookie so the session survives the outage', async () => {
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: outage })
    const { res, headers } = response()

    await refresh(request(undefined, 'remmi_rt=still-valid'), res as unknown as ApiResponse)

    expect(res.statusCode).toBe(503)
    expect(headers.get('set-cookie')).toBeUndefined()
  })

  it('clears the cookie when the token itself is rejected', async () => {
    auth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    })
    const { res, headers } = response()

    await refresh(request(undefined, 'remmi_rt=spent'), res as unknown as ApiResponse)

    expect(res.statusCode).toBe(401)
    expect(String(headers.get('set-cookie'))).toMatch(/^remmi_rt=;.*Max-Age=0/)
  })
})
