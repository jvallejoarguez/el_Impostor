import { test, expect } from '@playwright/test'

async function enter(page, url, name) {
  await page.goto(url)
  await page.getByRole('button', { name: 'Rechazar', exact: true }).click()
  await page.getByLabel('Tu nombre', { exact: true }).fill(name)
  await page.getByRole('button', { name: /^(Crear sala|Entrar a la sala) →$/ }).click()
}

test('a fourth player who arrives mid-game waits and enters the lobby on their own', async ({ browser }, testInfo) => {
  const contexts = await Promise.all(Array.from({ length: 5 }, () => browser.newContext({ viewport: { width: 390, height: 844 } })))
  const [host, guest, third, fourth, fifth] = await Promise.all(contexts.map(context => context.newPage()))
  const group = [host, guest, third]
  const received = []
  fourth.on('websocket', ws => {
    if (ws.url().includes('/rooms/')) ws.on('framereceived', ({ payload }) => { if (payload !== 'pong') received.push(JSON.parse(payload)) })
  })
  const waiting = page => page.getByRole('heading', { name: 'Partida en curso' })
  try {
    await enter(host, '/?create=1', 'Ana')
    await expect(host.getByRole('button', { name: '＋ Invitar / QR' })).toBeVisible()
    const url = host.url()
    await host.getByRole('button', { name: 'Reducir Rondas antes de votar' }).click()
    for (const [page, name] of [[guest, 'Bruno'], [third, 'Clara']]) {
      await enter(page, url, name)
      await page.getByRole('button', { name: 'Estoy listo →' }).click()
    }
    await host.getByRole('button', { name: 'Empezar partida →' }).click()
    await expect(host.getByLabel('Tu pista')).toBeVisible({ timeout: 20000 })

    await enter(fourth, url, 'Diego')
    await expect(waiting(fourth)).toBeVisible()
    await expect(fourth.getByRole('button', { name: 'Reintentar conexión' })).toHaveCount(0)
    await fourth.screenshot({ path: testInfo.outputPath('waiting-mobile.png'), fullPage: true })
    await fourth.reload() // e.g. a phone that discarded the tab
    await expect(waiting(fourth)).toBeVisible()

    await enter(fifth, url, 'Elena')
    await expect(waiting(fifth)).toBeVisible()
    await fifth.getByRole('button', { name: 'Cancelar espera' }).click()
    await expect(fifth.getByRole('button', { name: 'Crear sala', exact: false })).toBeVisible()

    for (const [page, clue] of [[host, 'Sabana'], [guest, 'Melena'], [third, 'Corona']]) {
      await page.getByLabel('Tu pista').fill(clue, { timeout: 20000 })
      await page.getByLabel('Tu pista').press('Enter')
    }
    for (const page of group) {
      await page.getByRole('button', { name: 'Votar a Ana', exact: true }).click({ timeout: 10000 })
      await page.getByRole('button', { name: 'Confirmar voto →' }).click()
    }
    await expect(host.getByRole('button', { name: '↻ Otra partida' })).toBeVisible()
    await expect(waiting(fourth)).toBeVisible()
    // Nothing about the game reaches someone who is only waiting.
    expect([...new Set(received.map(message => message.type))].sort()).toEqual(['PONG', 'WAITING'])

    await host.getByRole('button', { name: '↻ Otra partida' }).click()
    await expect(fourth.getByRole('button', { name: 'Estoy listo →' })).toBeVisible()
    for (const page of [...group, fourth]) await expect(page.getByRole('region', { name: 'El grupo', exact: true })).toContainText('4 / 8')
    await expect(host.getByRole('region', { name: 'El grupo', exact: true })).not.toContainText('Elena')
    expect(received.some(message => message.type === 'ROLE')).toBe(false)
  } finally { await Promise.all(contexts.map(context => context.close())) }
})

test('waiting survives dropped connections and a full room counts as a single failed entry', async ({ page }) => {
  let joins = 0, socket
  await page.routeWebSocket('**/rooms/ABCD/ws', ws => {
    socket = ws
    ws.onMessage(raw => {
      if (raw === 'ping' || JSON.parse(raw).type !== 'JOIN') return
      joins++
      const reply = joins < 4 ? { type: 'WAITING', payload: {} } : { type: 'ERROR', payload: { reason: 'room_full', message: 'Sala llena.' } }
      ws.send(JSON.stringify(reply))
    })
  })
  const failures = []
  await page.addInitScript(() => { navigator.sendBeacon = () => false }) // fetch bodies are readable here
  await page.route('**/events', route => {
    const event = route.request().postDataJSON()
    if (event.event === 'join_failed') failures.push(event.context.method)
    return route.fulfill({ status: 200, body: '{}' })
  })
  await page.goto('/?room=ABCD')
  await page.getByRole('button', { name: 'Aceptar medición', exact: true }).click()
  await page.getByLabel('Tu nombre', { exact: true }).fill('Diego')
  await page.getByRole('button', { name: 'Entrar a la sala →' }).click()
  for (const expected of [1, 2, 3]) {
    await expect.poll(() => joins).toBe(expected)
    await expect(page.getByRole('heading', { name: 'Partida en curso' })).toBeVisible()
    if (expected < 3) await socket.close({ code: 1012, reason: 'restart' })
  }
  expect(failures).toEqual([])
  socket.send(JSON.stringify({ type: 'LOBBY_OPEN', payload: {} }))
  await expect(page.getByRole('alert')).toHaveText('Sala llena.')
  await expect(page.getByRole('button', { name: 'Reintentar conexión' })).toBeVisible()
  expect(joins).toBe(4)
  await expect.poll(() => failures).toEqual(['room_full'])
})
