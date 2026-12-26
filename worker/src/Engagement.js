import { cleanEvent, cleanFeedback } from '../../shared/engagement.js'

export const RETENTION_DAYS = 30
// Applied separately to browser and server events. Each stored event writes about 3 rows, so both caps together
// stay near 30,000 of the 100,000 rows/day that the free plan shares with the game rooms.
export const MAX_DAILY_EVENTS = 5000
const DAY = 86400000
const HISTORY = 'history' // Same class, single object: anonymous daily totals kept after the day itself expires.
export const dayKey = (time = Date.now()) => new Date(time).toISOString().slice(0, 10)
export const engagementStub = (env, day = dayKey()) => env.ENGAGEMENT.get(env.ENGAGEMENT.idFromName(day))

// One object per UTC day; it is independent of game rooms and their alarms.
export class Engagement {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.rates = new Map()
  }

  // Opinions, e-mails and event ids never outlive RETENTION_DAYS; only the day's counters move to the history.
  async alarm() {
    const { storage } = this.ctx
    // Days opened before the `day` key existed are dated from their alarm, which fires at day + RETENTION_DAYS.
    const day = await storage.get('day') || dayKey(Date.now() - RETENTION_DAYS * DAY)
    const counters = [...(await storage.list({ prefix: 'count:' })).values()]
    try {
      if (counters.length) {
        const response = await engagementStub(this.env, HISTORY).fetch(new Request('https://internal/archive', { method: 'POST', body: JSON.stringify({ day, counters }) }))
        if (!response.ok) throw new Error('History unavailable')
      }
      await storage.deleteAll()
    } catch {
      // Keep only the counters and retry in an hour; everything personal still goes on time.
      console.warn('Engagement history pending', day)
      await storage.put('day', day)
      await storage.setAlarm(Date.now() + 3600000)
      for (const prefix of ['feedback:', 'seen:']) {
        let keys
        while ((keys = [...(await storage.list({ prefix, limit: 128 })).keys()]).length) await storage.delete(keys)
      }
    }
  }

  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/report') {
      const counters = await this.ctx.storage.list({ prefix: 'count:' })
      const feedback = await this.ctx.storage.list({ prefix: 'feedback:' })
      return Response.json({ counters: [...counters.values()], feedback: [...feedback.values()] })
    }
    if (url.pathname === '/archive') {
      const { day, counters } = await request.json()
      const rows = counters.map(row => Object.fromEntries(Object.entries(row).filter(([, value]) => value)))
      // Storage rejects values over 2 MB, so a very busy day spans several keys. Rewriting a day is idempotent.
      for (let i = 0; i < rows.length; i += 1000) await this.ctx.storage.put(`day:${day}:${String(i).padStart(6, '0')}`, rows.slice(i, i + 1000))
      return Response.json({ ok: true })
    }
    if (url.pathname === '/history') {
      const days = new Map()
      for (const [key, rows] of await this.ctx.storage.list({ prefix: 'day:' })) {
        const day = key.slice(4, 14)
        days.set(day, [...(days.get(day) || []), ...rows])
      }
      return Response.json({ days: [...days].map(([day, counters]) => ({ day, counters })) })
    }
    const { data, trusted = false, ip = 'unknown' } = await request.json()
    const isFeedback = url.pathname === '/feedback'
    const value = isFeedback ? cleanFeedback(data) : cleanEvent(data, trusted)
    if (!value) return Response.json({ error: 'Datos no válidos.' }, { status: 400 })
    if (!trusted && !isFeedback && !value.consent) return Response.json({ error: 'La medición requiere consentimiento previo.' }, { status: 403 })

    if (!trusted) {
      const hour = Math.floor(Date.now() / 3600000)
      if (this.rateHour !== hour) { this.rates.clear(); this.rateHour = hour }
      const key = `${isFeedback ? 'feedback' : 'event'}:${ip}`
      const used = this.rates.get(key) || 0
      if (used >= (isFeedback ? 30 : 600) || (this.rates.size >= 5000 && !this.rates.has(key))) {
        return Response.json({ error: 'Demasiados envíos. Prueba más tarde.' }, { status: 429 })
      }
      this.rates.set(key, used + 1) // IPs exist only in memory, never in storage or reports.
    }

    // Transactions prevent retries or simultaneous votes from double-counting.
    return this.ctx.storage.transaction(async storage => {
      const key = `${isFeedback ? 'feedback' : 'seen'}:${value.id}:${isFeedback ? '' : value.event}`
      const existing = await storage.get(key)
      if (existing) {
        // The reason for a one-tap rating arrives later under the same id: add it once, never as another opinion.
        if (isFeedback && value.topic && !existing.topic && value.kind === 'rating' && existing.kind === 'rating' && value.rating === existing.rating) {
          await storage.put(key, { ...existing, topic: value.topic })
        }
        return Response.json({ ok: true })
      }
      const usageKey = isFeedback ? 'feedbackCount' : trusted ? 'serverEventCount' : 'eventCount'
      const usage = await storage.get(usageKey) || 0
      if (usage >= (isFeedback ? 500 : MAX_DAILY_EVENTS)) return Response.json({ error: 'Prueba de nuevo mañana.' }, { status: 429 })
      if (!await storage.getAlarm()) {
        await storage.put('day', dayKey())
        await storage.setAlarm((Math.floor(Date.now() / DAY) + RETENTION_DAYS) * DAY)
      }
      if (isFeedback) {
        await storage.put(key, { ...value, receivedAt: new Date().toISOString() })
      } else {
        const dimensions = { event: value.event, ...value.attribution, method: value.context.method || '', wasInvited: value.context.wasInvited === true,
          ...(value.event === 'page_view' || value.event === 'client_error' ? { path: value.context.path || '/', phase: value.context.phase || '' } : {}),
          ...(value.event === 'client_error' ? Object.fromEntries(['version', 'errorName', 'script', 'line', 'column'].filter(key => value.context[key] != null).map(key => [key, value.context[key]])) : {}),
        }
        const counterKey = `count:${JSON.stringify(dimensions)}`
        const counter = await storage.get(counterKey) || { ...dimensions, count: 0 }
        await storage.put(counterKey, { ...counter, count: counter.count + 1 })
        await storage.put(key, trusted ? true : { consent: value.consent })
      }
      await storage.put(usageKey, usage + 1)
      return Response.json({ ok: true })
    })
  }
}

// Failures in optional measurement must never reject a move or interrupt an alarm.
export function recordRoomEvent(ctx, env, event, id, attribution, context = {}) {
  if (!env.ENGAGEMENT) return
  const work = Promise.resolve().then(() => engagementStub(env).fetch(new Request('https://internal/event', {
    method: 'POST', body: JSON.stringify({ trusted: true, data: { id, event, attribution, context } }),
  }))).then(response => { if (!response.ok) console.warn('Engagement event rejected', event, response.status) })
    .catch(() => console.warn('Engagement temporarily unavailable'))
  ctx.waitUntil(work)
}

async function readSmallJson(request) {
  if (Number(request.headers.get('Content-Length')) > 8192) return null
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 8192) { await reader.cancel(); return null }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try { return JSON.parse(new TextDecoder().decode(bytes)) } catch { return null }
}

export async function handleEngagement(request, env, cors) {
  const url = new URL(request.url)
  const headers = { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  const reply = (data, status) => Response.json(data, { status, headers })
  if (!env.ENGAGEMENT) return reply({ error: 'Servicio no disponible.' }, 503)
  if (url.pathname === '/insights/report' && request.method === 'GET') {
    const token = env.INSIGHTS_READ_TOKEN
    if (!token || token.length < 32) return reply({ error: 'El informe necesita una clave privada.' }, 503)
    if (request.headers.get('Authorization') !== `Bearer ${token}`) return reply({ error: 'No autorizado.' }, 401)
    const days = Number(url.searchParams.get('days') || 7)
    if (!Number.isInteger(days) || days < 1 || days > RETENTION_DAYS) return reply({ error: 'days debe estar entre 1 y 30.' }, 400)
    return reply(await readEngagementReport(env, days), 200)
  }
  if (!['/events', '/feedback'].includes(url.pathname) || request.method !== 'POST') return reply({ error: 'Not found' }, 404)
  const origins = (env.FRONTEND_ORIGINS || env.FRONTEND_ORIGIN || '').split(',').map(v => v.trim())
  if (!origins.includes(request.headers.get('Origin'))) return reply({ error: 'Origen no permitido.' }, 403)
  const data = await readSmallJson(request)
  if (!data) return reply({ error: 'Datos no válidos o demasiado largos.' }, 400)
  const response = await engagementStub(env).fetch(new Request(`https://internal${url.pathname === '/feedback' ? '/feedback' : '/event'}`, {
    method: 'POST', body: JSON.stringify({ data, ip: request.headers.get('CF-Connecting-IP') || 'unknown' }),
  }))
  return new Response(response.body, { status: response.status, headers })
}

export async function readEngagementReport(env, days) {
  if (!Number.isInteger(days) || days < 1 || days > RETENTION_DAYS) throw new Error('Invalid report period')
  const reports = []
  const now = Date.now()
  // Pin the date once, including when the request crosses midnight.
  for (let offset = 0; offset < days; offset += 5) {
    reports.push(...await Promise.all(Array.from({ length: Math.min(5, days - offset) }, async (_, i) => {
      const day = dayKey(now - (offset + i) * DAY)
      const response = await engagementStub(env, day).fetch('https://internal/report')
      if (!response.ok) throw new Error('Incomplete report')
      return { day, ...await response.json() }
    })))
  }
  return { retentionDays: RETENTION_DAYS, generatedAt: new Date(now).toISOString(), measurementVersion: 'admin-v1', reports }
}

// Days older than the retention window. Streamed as is: years of totals would be slow to parse here.
export const readEngagementHistory = env => engagementStub(env, HISTORY).fetch('https://internal/history')
