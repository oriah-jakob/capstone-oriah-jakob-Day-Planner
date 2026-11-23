import { expect, test, type Page } from '@playwright/test'

import { registerUser } from './utils/auth'

/** The preview server sends the production CSP, so the whole suite runs under it; this walks the app looking for violations. */

declare global {
  interface Window {
    cspViolations?: string[]
  }
}

// Also catches violations whose error is swallowed, which never reach the console.
async function recordViolations(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      ;(window.cspViolations ??= []).push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
}

const violationsOn = (page: Page) => page.evaluate(() => window.cspViolations ?? [])

test('the app works under the content security policy', async ({ page }) => {
  await recordViolations(page)
  const seen: string[] = []

  const document = await page.goto('/login')
  expect(document?.headers()['content-security-policy']).toContain("script-src 'self'")

  await registerUser(page)
  seen.push(...(await violationsOn(page)))

  await page.goto('/tasks/new?date=2026-09-16')
  await page.getByLabel('Task title').fill('Dentist')
  await page.getByLabel('Start time').fill('09:00')
  await page.getByLabel('End time').fill('10:00')
  await page.getByRole('button', { name: 'Create Task' }).click()

  // The dialog locks scrolling by injecting a style element, which the policy has to allow.
  await page.getByRole('button', { name: 'Delete Dentist' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  seen.push(...(await violationsOn(page)))

  for (const path of ['/tasks', '/family', '/settings', '/profile']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    seen.push(...(await violationsOn(page)))
  }

  expect(seen).toEqual([])
})
