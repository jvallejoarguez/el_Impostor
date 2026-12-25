import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

const openOn = async (page, date) => {
  const chunks = []
  page.on('request', request => { if (request.url().includes('christmas-home')) chunks.push(request.url()) })
  await page.clock.setFixedTime(new Date(date))
  await page.goto('/')
  await page.getByRole('button', { name: 'Rechazar', exact: true }).click()
  return chunks
}

test('the home dresses up for Christmas without getting in the way', async ({ page }, testInfo) => {
  await openOn(page, '2026-12-25T12:00:00')
  await expect(page.locator('.xmas-flake').first()).toBeAttached()
  await expect(page.locator('.xmas-snowman')).toBeVisible()
  await page.waitForTimeout(1000) // the decorations fade in
  await page.screenshot({ path: testInfo.outputPath('christmas-mobile.png') })
  // The page keeps the phone's width, so the fixed sound button stays on screen.
  expect(await page.evaluate(() => innerWidth)).toBe(390)
  await expect(page.getByRole('button', { name: 'Silenciar sonidos' })).toBeInViewport({ ratio: 1 })
  // Only the home is decorated, and the snow leaves with it.
  await page.getByRole('button', { name: 'Unirse con código' }).click()
  await expect(page.getByRole('heading', { name: 'Unirse a una sala' })).toBeVisible()
  await expect(page.locator('.xmas-sky')).toHaveCount(0)
})

test('the snow stands still when the visitor prefers reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openOn(page, '2027-01-02T12:00:00')
  await expect(page.locator('.xmas-flake').first()).toBeAttached()
  expect(await page.evaluate(() => document.getAnimations().filter(a => a.effect.target?.matches?.('.xmas-flake')).length)).toBe(0)
})

test('the home works without decorations if their chunk fails to load', async ({ page }) => {
  await page.route(/christmas-home/, route => route.abort())
  await openOn(page, '2026-12-28T12:00:00')
  await expect(page.getByRole('button', { name: 'Crear sala' })).toBeVisible()
  await expect(page.locator('.xmas-sky')).toHaveCount(0)
})

test('nothing is downloaded or shown out of season', async ({ page }) => {
  const chunks = await openOn(page, '2027-01-03T12:00:00')
  await page.waitForLoadState('networkidle')
  expect(chunks).toEqual([])
  await expect(page.locator('.home-page--xmas, .xmas-sky')).toHaveCount(0)
})
