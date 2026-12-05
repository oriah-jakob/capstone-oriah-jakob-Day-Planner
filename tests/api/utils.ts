import { randomUUID } from 'node:crypto'

import { expect, type APIRequestContext } from '@playwright/test'

export const PASSWORD = 'Str0ng!Pass'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set; copy .env.example to .env.local`)
  return value
}

const SUPABASE_URL = requireEnv('VITE_SUPABASE_URL')
const ANON_KEY = requireEnv('VITE_SUPABASE_ANON_KEY')

export type Session = {
  accessToken: string
  user: { id: string; email: string; firstName: string; lastName: string }
}

export async function registerAccount(request: APIRequestContext) {
  const email = `api-${randomUUID()}@example.com`
  const response = await request.post('/api/auth/register', {
    data: { firstName: 'Api', lastName: 'Tester', email, password: PASSWORD },
  })
  expect(response.status()).toBe(201)
  return { email, session: (await response.json()) as Session }
}

/** A PostgREST URL for a table, e.g. rest('tasks', 'select=id'). */
export function rest(table: string, query?: string) {
  return `${SUPABASE_URL}/rest/v1/${table}${query ? `?${query}` : ''}`
}

export const functionUrl = (name: string) => `${SUPABASE_URL}/functions/v1/${name}`

export type Slot = { timeZone: string; startsAt: Date; date: string; start: string; end: string }

/** A task slot starting `minutesAhead` from now, in a zone where it cannot run past midnight. */
export function upcomingSlot(minutesAhead: number): Slot {
  const startsAt = new Date(Math.ceil((Date.now() + minutesAhead * 60_000) / 60_000) * 60_000)
  for (const timeZone of ['America/Toronto', 'Asia/Tokyo']) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(startsAt)
        .map((part) => [part.type, part.value]),
    )
    const hour = Number(parts.hour)
    if (hour >= 1 && hour <= 21) {
      return {
        timeZone,
        startsAt,
        date: `${parts.year}-${parts.month}-${parts.day}`,
        start: `${parts.hour}:${parts.minute}`,
        end: `${String(hour + 2).padStart(2, '0')}:${parts.minute}`,
      }
    }
  }
  throw new Error('Toronto and Tokyo cannot both be near midnight')
}

export function headers(accessToken?: string) {
  return {
    apikey: ANON_KEY,
    Prefer: 'return=representation',
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  }
}
