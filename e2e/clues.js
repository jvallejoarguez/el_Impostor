import { expect } from '@playwright/test'

// A random player opens each round, so every clue goes to whoever has the turn.
export async function giveClues(pages, clues) {
  const pending = [...pages]
  for (const clue of clues) {
    let turn = -1
    await expect.poll(async () => {
      const visible = await Promise.all(pending.map(page => page.getByLabel('Tu pista').isVisible()))
      return (turn = visible.indexOf(true))
    }, { timeout: 20000 }).toBeGreaterThanOrEqual(0)
    const [page] = pending.splice(turn, 1)
    await page.getByLabel('Tu pista').fill(clue)
    await page.getByLabel('Tu pista').press('Enter')
  }
}
