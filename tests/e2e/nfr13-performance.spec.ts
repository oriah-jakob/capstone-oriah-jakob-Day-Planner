import { expect, test } from '@playwright/test'

import { headers, PASSWORD, registerAccount, rest } from '../api/utils'

/** NFR-13: the daily timeline loads within 1.5 seconds under normal conditions. */

const BUDGET_MS = 1500
const DAY = '2026-09-16'
const TASKS = 40

test('a busy day renders within 1.5 seconds on ordinary broadband', async ({ page, request }) => {
  const { email, session } = await registerAccount(request)
  const seeded = await request.post(rest('tasks'), {
    headers: headers(session.accessToken),
    data: Array.from({ length: TASKS }, (_, i) => {
      const minutes = 6 * 60 + i * 20
      const at = (m: number) =>
        `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      return {
        title: `Task ${i + 1}`,
        task_type_id: (i % 7) + 1,
        task_date: DAY,
        start_time: at(minutes),
        end_time: at(minutes + 15),
        note: i % 3 === 0 ? 'Bring the notes' : null,
      }
    }),
  })
  expect(seeded.status()).toBe(201)
  await page.request.post('/api/auth/login', { data: { email, password: PASSWORD } })

  // A 20 Mbps line with 40 ms of latency, on a CPU half as fast as the test machine.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 40,
    downloadThroughput: (20 * 1024 * 1024) / 8,
    uploadThroughput: (5 * 1024 * 1024) / 8,
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 2 })

  await page.goto(`/?date=${DAY}`, { waitUntil: 'commit' })
  // Checked every frame inside the page, so the time is not rounded up to Playwright's polling.
  const rendered = await page.waitForFunction(
    (count) =>
      document.querySelectorAll('main li').length === count && Math.round(performance.now()),
    TASKS,
    { polling: 'raf' },
  )
  const elapsed = (await rendered.jsonValue()) as number
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(TASKS)

  test.info().annotations.push({ type: 'timeline-ms', description: String(elapsed) })
  expect(elapsed).toBeLessThan(BUDGET_MS)
})
