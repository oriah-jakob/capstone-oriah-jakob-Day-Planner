import { expect, test, type Page } from '@playwright/test'

import { registerUser } from './utils/auth'

/** A-02 / NFR-11 (WCAG 1.4.4): text at 200% loses no content or function. */

async function enlargeText(page: Page) {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(0)
}

test.describe('A-02 text scaling to 200%', () => {
  for (const [path, submit] of [
    ['/login', 'Log in'],
    ['/register', 'Create Account'],
  ] as const) {
    test(`${path} stays usable`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await enlargeText(page)

      await expectNoSidewaysScroll(page)
      // Scrolling down is allowed at 200%; the button only has to be reachable.
      const button = page.getByRole('button', { name: submit, exact: true })
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport()
    })
  }

  test('signed-in pages stay usable', async ({ page }) => {
    await registerUser(page)

    for (const path of ['/', '/tasks', '/tasks/new', '/family', '/settings', '/profile']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await enlargeText(page)
      await expectNoSidewaysScroll(page)
    }
  })

  test('pages reflow at 200% browser zoom, which leaves 640px of width', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 720 })
    await registerUser(page)

    for (const path of ['/', '/tasks', '/tasks/new', '/family', '/settings', '/profile']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoSidewaysScroll(page)
    }
  })

  test('a task can still be created with enlarged text', async ({ page }) => {
    await registerUser(page)
    await page.goto('/tasks/new?date=2026-09-16')
    await enlargeText(page)

    await page.getByLabel('Task title').fill('Dentist')
    await page.getByLabel('Start time').fill('09:00')
    await page.getByLabel('End time').fill('10:00')
    await page.getByRole('button', { name: 'Create Task' }).click()

    await expect(
      page.getByRole('main').getByRole('listitem').filter({ hasText: 'Dentist' }),
    ).toBeVisible()
    await expectNoSidewaysScroll(page)
  })
})
