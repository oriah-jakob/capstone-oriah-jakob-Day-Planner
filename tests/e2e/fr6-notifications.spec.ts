import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { headers, PASSWORD, registerAccount, rest, upcomingSlot, type Session } from '../api/utils'
import { expectNoAccessibilityViolations } from './utils/a11y'

/** FR-20 reminders through the UI: F6-01 and F6-02. The queue is read back over the API. */

let session: Session

type QueuedReminder = { status: string; scheduled_send_at: string }

async function reminders(request: APIRequestContext) {
  const response = await request.get(
    rest('notification_queue', 'select=status,scheduled_send_at'),
    {
      headers: headers(session.accessToken),
    },
  )
  return (await response.json()) as QueuedReminder[]
}

async function createTaskSoon(page: Page, request: APIRequestContext) {
  const slot = upcomingSlot(30)
  await request.patch(rest('profiles', `id=eq.${session.user.id}`), {
    headers: headers(session.accessToken),
    data: { timezone: slot.timeZone },
  })

  await page.goto(`/tasks/new?date=${slot.date}`)
  await page.getByLabel('Task title').fill('Dentist')
  await page.getByLabel('Start time').fill(slot.start)
  await page.getByLabel('End time').fill(slot.end)
  await page.getByRole('button', { name: 'Create Task' }).click()
  await expect(
    page.getByRole('main').getByRole('listitem').filter({ hasText: 'Dentist' }),
  ).toBeVisible()
  return slot
}

const reminderToggle = (page: Page) => page.getByLabel('Email me before my tasks start')

test.beforeEach(async ({ page, request }) => {
  const account = await registerAccount(request)
  session = account.session
  await page.request.post('/api/auth/login', { data: { email: account.email, password: PASSWORD } })
})

test.describe('F6-01 notification setting impacts schedule', () => {
  test('a task 30 minutes away is reminded 15 minutes before it starts', async ({
    page,
    request,
  }) => {
    await page.goto('/settings')
    await expect(page.getByLabel('Lead time (minutes)')).toHaveValue('15')

    const slot = await createTaskSoon(page, request)

    const queued = await reminders(request)
    expect(queued).toHaveLength(1)
    expect(queued[0]?.status).toBe('pending')
    expect(Date.parse(queued[0]?.scheduled_send_at ?? '')).toBe(
      slot.startsAt.getTime() - 15 * 60_000,
    )
  })

  test('saving a new lead time moves the reminder', async ({ page, request }) => {
    const slot = await createTaskSoon(page, request)

    await page.goto('/settings')
    await page.getByLabel('Lead time (minutes)').fill('25')
    await page.getByRole('button', { name: 'Save lead time' }).click()
    await expect(page.getByRole('alert')).toHaveText('Reminder lead time saved.')

    const [reminder] = await reminders(request)
    expect(Date.parse(reminder?.scheduled_send_at ?? '')).toBe(
      slot.startsAt.getTime() - 25 * 60_000,
    )
  })
})

test.describe('F6-02 disable notifications', () => {
  test('the setting is saved and no reminder is scheduled', async ({ page, request }) => {
    await page.goto('/settings')
    await expect(reminderToggle(page)).toBeChecked()

    await reminderToggle(page).click()
    await expect(page.getByText('Reminder emails are off.')).toBeVisible()
    await page.reload()
    await expect(reminderToggle(page)).not.toBeChecked()

    await page.goto('/profile')
    await expect(page.locator('dt:text-is("Default reminder") + dd')).toHaveText(
      'Reminder emails are off',
    )

    await createTaskSoon(page, request)
    expect(await reminders(request)).toEqual([])
  })

  test('turning reminders off cancels a pending one and on brings it back', async ({
    page,
    request,
  }) => {
    await createTaskSoon(page, request)
    expect((await reminders(request)).map((r) => r.status)).toEqual(['pending'])

    await page.goto('/settings')
    await reminderToggle(page).click()
    await expect(page.getByText('Reminder emails are off.')).toBeVisible()
    expect((await reminders(request)).map((r) => r.status)).toEqual(['cancelled'])

    await reminderToggle(page).click()
    await expect(page.getByText('Reminder emails are on.')).toBeVisible()
    expect((await reminders(request)).map((r) => r.status)).toEqual(['pending'])
  })
})

test('the settings page has no accessibility violations with reminders off', async ({ page }) => {
  await page.goto('/settings')
  await reminderToggle(page).click()
  await expect(page.getByText('Reminder emails are off.')).toBeVisible()
  await expectNoAccessibilityViolations(page)
})
