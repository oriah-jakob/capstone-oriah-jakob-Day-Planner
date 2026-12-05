import { expect, test, type APIRequestContext } from '@playwright/test'

import {
  formatReminderDate,
  formatReminderTime,
} from '../../supabase/functions/_shared/reminder-email.ts'
import { functionUrl, headers, registerAccount, rest, upcomingSlot, type Slot } from './utils'

/** FR-20 at the API layer: how reminders are scheduled (F6-01, F6-02) and how they are sent. */

type Account = Awaited<ReturnType<typeof registerAccount>>
type Queued = { task_id: string; status: string; scheduled_send_at: string; sent_at: string | null }

const SENDER_SECRET = process.env.REMINDER_SENDER_SECRET ?? 'local-reminder-sender-secret'
const MAILPIT_URL =
  process.env.MAILPIT_URL ?? `http://127.0.0.1:${process.env.SUPABASE_INBUCKET_PORT ?? '54324'}`

const MINUTE = 60_000

async function updateProfile(request: APIRequestContext, account: Account, patch: object) {
  return request.patch(rest('profiles', `id=eq.${account.session.user.id}`), {
    headers: headers(account.session.accessToken),
    data: patch,
  })
}

async function createTask(request: APIRequestContext, account: Account, task: object) {
  const response = await request.post(rest('tasks'), {
    headers: headers(account.session.accessToken),
    data: { title: 'Dentist', task_type_id: 1, ...task },
  })
  expect(response.status()).toBe(201)
  const [row] = (await response.json()) as { id: string }[]
  return row.id
}

async function createTaskSoon(request: APIRequestContext, account: Account, extra: object = {}) {
  const slot = upcomingSlot(30)
  await updateProfile(request, account, { timezone: slot.timeZone })
  const id = await createTask(request, account, {
    task_date: slot.date,
    start_time: slot.start,
    end_time: slot.end,
    ...extra,
  })
  return { id, slot }
}

async function queue(request: APIRequestContext, account: Account) {
  const response = await request.get(
    rest('notification_queue', 'select=task_id,status,scheduled_send_at,sent_at'),
    { headers: headers(account.session.accessToken) },
  )
  return (await response.json()) as Queued[]
}

async function reminderFor(request: APIRequestContext, account: Account, taskId: string) {
  return (await queue(request, account)).find((row) => row.task_id === taskId)
}

const sendAt = (row: Queued | undefined) => Date.parse(row?.scheduled_send_at ?? '')
const minutesBefore = (slot: Slot, minutes: number) => slot.startsAt.getTime() - minutes * MINUTE

test.describe('scheduling (FR-20.1)', () => {
  test('F6-01: a task 30 minutes away is due 15 minutes before it starts', async ({ request }) => {
    const account = await registerAccount(request)
    const { id, slot } = await createTaskSoon(request, account)

    const reminder = await reminderFor(request, account, id)
    expect(reminder?.status).toBe('pending')
    expect(sendAt(reminder)).toBe(minutesBefore(slot, 15))
  })

  test('works in the profile time zone across the March daylight saving change', async ({
    request,
  }) => {
    const account = await registerAccount(request)
    await updateProfile(request, account, {
      timezone: 'America/Toronto',
      notification_timer_minutes: 60,
    })

    const standard = await createTask(request, account, {
      task_date: '2027-03-13',
      start_time: '09:00',
      end_time: '10:00',
    })
    const justAfterChange = await createTask(request, account, {
      task_date: '2027-03-14',
      start_time: '03:30',
      end_time: '04:00',
    })
    const daylight = await createTask(request, account, {
      task_date: '2027-03-15',
      start_time: '09:00',
      end_time: '10:00',
    })

    expect(sendAt(await reminderFor(request, account, standard))).toBe(
      Date.parse('2027-03-13T13:00:00Z'),
    )
    // 03:30 EDT less an hour is 01:30 EST; 02:30 never happens that night.
    expect(sendAt(await reminderFor(request, account, justAfterChange))).toBe(
      Date.parse('2027-03-14T06:30:00Z'),
    )
    expect(sendAt(await reminderFor(request, account, daylight))).toBe(
      Date.parse('2027-03-15T12:00:00Z'),
    )
  })

  test('follows the task when it moves and the lead time when it changes', async ({ request }) => {
    const account = await registerAccount(request)
    const { id, slot } = await createTaskSoon(request, account)

    await updateProfile(request, account, { notification_timer_minutes: 5 })
    expect(sendAt(await reminderFor(request, account, id))).toBe(minutesBefore(slot, 5))

    await request.patch(rest('tasks', `id=eq.${id}`), {
      headers: headers(account.session.accessToken),
      data: { task_date: '2027-01-05', start_time: '09:00', end_time: '10:00' },
    })
    const moved = await reminderFor(request, account, id)
    expect(moved?.status).toBe('pending')
    // 8:55 on Jan 5 in whichever zone the slot used.
    const expected = {
      'America/Toronto': '2027-01-05T13:55:00Z',
      'Asia/Tokyo': '2027-01-04T23:55:00Z',
    }
    expect(sendAt(moved)).toBe(Date.parse(expected[slot.timeZone as keyof typeof expected]))
  })

  test('a per-task lead time overrides the profile one', async ({ request }) => {
    const account = await registerAccount(request)
    const { id, slot } = await createTaskSoon(request, account, {
      notification_override_minutes: 20,
    })

    expect(sendAt(await reminderFor(request, account, id))).toBe(minutesBefore(slot, 20))
  })

  test('completing a task cancels its reminder and reopening it restores it', async ({
    request,
  }) => {
    const account = await registerAccount(request)
    const { id } = await createTaskSoon(request, account)
    const byId = rest('tasks', `id=eq.${id}`)
    const asOwner = headers(account.session.accessToken)

    await request.patch(byId, { headers: asOwner, data: { completion_status: 'completed' } })
    expect((await reminderFor(request, account, id))?.status).toBe('cancelled')

    await request.patch(byId, { headers: asOwner, data: { completion_status: 'not_completed' } })
    expect((await reminderFor(request, account, id))?.status).toBe('pending')
  })

  test('deleting a task removes its reminder', async ({ request }) => {
    const account = await registerAccount(request)
    const { id } = await createTaskSoon(request, account)

    await request.delete(rest('tasks', `id=eq.${id}`), {
      headers: headers(account.session.accessToken),
    })
    expect(await queue(request, account)).toEqual([])
  })

  test('a task that has already started gets no reminder', async ({ request }) => {
    const account = await registerAccount(request)
    await createTask(request, account, {
      task_date: '2026-01-05',
      start_time: '09:00',
      end_time: '10:00',
    })

    expect(await queue(request, account)).toEqual([])
  })

  test('F6-02: with reminders off nothing is scheduled', async ({ request }) => {
    const account = await registerAccount(request)
    const before = await createTaskSoon(request, account)

    await updateProfile(request, account, { notifications_enabled: false })
    expect((await reminderFor(request, account, before.id))?.status).toBe('cancelled')

    const after = await createTaskSoon(request, account)
    expect(await reminderFor(request, account, after.id)).toBeUndefined()

    await updateProfile(request, account, { notifications_enabled: true })
    const statuses = (await queue(request, account)).map((row) => row.status)
    expect(statuses).toEqual(['pending', 'pending'])
  })

  test('rejects a time zone that does not exist', async ({ request }) => {
    const account = await registerAccount(request)

    const response = await updateProfile(request, account, { timezone: 'Mars/Olympus' })
    expect(response.status()).toBe(400)
  })
})

test.describe('the queue is private and read-only', () => {
  test('only the recipient can read a reminder', async ({ request }) => {
    const owner = await registerAccount(request)
    const other = await registerAccount(request)
    await createTaskSoon(request, owner)

    expect(await queue(request, owner)).toHaveLength(1)
    expect(await queue(request, other)).toEqual([])
    const anonymous = await request.get(rest('notification_queue', 'select=*'), {
      headers: headers(),
    })
    expect(anonymous.status()).toBe(401)
  })

  test('users cannot write reminders or run the sender functions', async ({ request }) => {
    const account = await registerAccount(request)
    const { id } = await createTaskSoon(request, account)
    const asUser = headers(account.session.accessToken)

    const insert = await request.post(rest('notification_queue'), {
      headers: asUser,
      data: {
        task_id: id,
        recipient_user_id: account.session.user.id,
        scheduled_send_at: new Date().toISOString(),
      },
    })
    const update = await request.patch(rest('notification_queue', `task_id=eq.${id}`), {
      headers: asUser,
      data: { status: 'sent' },
    })
    const claim = await request.post(rest('rpc/claim_due_reminders'), { headers: asUser, data: {} })

    for (const response of [insert, update, claim]) expect(response.status()).toBe(403)
    expect((await reminderFor(request, account, id))?.status).toBe('pending')
  })
})

test.describe('sending (FR-20, FR-20.2)', () => {
  test('the sender refuses a caller without the shared secret', async ({ request }) => {
    const missing = await request.post(functionUrl('send-notifications'))
    const wrong = await request.post(functionUrl('send-notifications'), {
      headers: { Authorization: 'Bearer not-the-secret' },
    })

    expect(missing.status()).toBe(401)
    expect(wrong.status()).toBe(401)
  })

  test('a due reminder is emailed with the task details and marked sent', async ({ request }) => {
    const account = await registerAccount(request)
    await updateProfile(request, account, { notification_timer_minutes: 1440 })
    const { id, slot } = await createTaskSoon(request, account, { note: 'Bring the Ch 5 notes' })

    const run = await request.post(functionUrl('send-notifications'), {
      headers: { Authorization: `Bearer ${SENDER_SECRET}` },
    })
    expect(run.status()).toBe(200)

    // The cron job may have sent it first; either way it ends up sent exactly once.
    await expect.poll(async () => (await reminderFor(request, account, id))?.status).toBe('sent')

    let messageId = ''
    await expect
      .poll(async () => {
        const search = await request.get(
          `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${account.email}"`)}`,
        )
        const found = (await search.json()) as { messages: { ID: string }[] }
        messageId = found.messages[0]?.ID ?? ''
        return found.messages.length
      })
      .toBe(1)

    const message = (await (
      await request.get(`${MAILPIT_URL}/api/v1/message/${messageId}`)
    ).json()) as {
      Subject: string
      Text: string
    }
    const start = formatReminderTime(slot.start)
    expect(message.Subject).toBe(`Reminder: Dentist at ${start}`)
    for (const detail of [
      'Dentist',
      formatReminderDate(slot.date),
      `${start} to ${formatReminderTime(slot.end)}`,
      'Note: Bring the Ch 5 notes',
    ]) {
      expect(message.Text).toContain(detail)
    }
  })
})
