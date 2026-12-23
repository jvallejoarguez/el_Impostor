import { describe, it, expect } from 'vitest'
import { summarizeReport, splitPeriod, mergeHistory, groupDaily, reportCsv, weekdayAverages, replyMailto } from '../src/admin/report.js'

describe('private dashboard measures', () => {
  it('keeps diagnostics distinct and separates JavaScript errors from disconnections', () => {
    const report = { reports: [{ day: '2026-10-03', feedback: [], counters: [
      { event: 'client_error', method: 'script_error', count: 7 },
      { event: 'client_error', method: 'script_error', errorName: 'TypeError', script: 'app', line: 42, column: 123, version: 'new', count: 2 },
      { event: 'client_error', method: 'unhandled_rejection', count: 5 },
      { event: 'client_error', method: 'socket_disconnected', count: 26 },
      { event: 'join_rejected', method: 'game_in_progress', count: 24 },
    ] }] }
    const summary = summarizeReport(report)
    expect(summary.errors).toHaveLength(5)
    expect(summary.javascriptErrors).toBe(14)
    expect(summary.disconnections).toBe(26)
    expect(summary.clientErrors).toBe(40)
    expect(summary.serverErrors).toBe(24)
  })
  it('counts app waitlist taps by platform and leaves labeled tests out', () => {
    const report = { reports: [{ day: '2026-11-18', feedback: [], counters: [
      { event: 'app_waitlist', method: 'android', count: 3 }, { event: 'app_waitlist', method: 'ios', count: 2 },
      { event: 'app_waitlist', method: 'android', medium: 'qa', count: 9 },
    ] }] }
    expect(summarizeReport(report).waitlist).toEqual({ android: 3, ios: 2 })
    expect(summarizeReport({ reports: [] }).waitlist).toEqual({})
  })
  it('separates page paths from landings, omits labeled tests and never derives failed games', () => {
    const report = { reports: [{ day: '2026-09-24', counters: [
      { event: 'visit', landing: '/guide/', count: 3 },
      { event: 'page_view', path: '/', landing: '/guide/', count: 5 },
      { event: 'page_view', path: '/guide/', landing: '/', count: 2 },
      { event: 'game_started', count: 7 }, { event: 'game_finished', count: 5 },
      { event: 'game_finished', source: 'verification', count: 1 },
      { event: 'game_interrupted', count: 1 },
      { event: 'join_failed', method: 'rejected', count: 2 },
      { event: 'join_rejected', method: 'room_full', count: 2 },
    ], feedback: [{ id: '1', receivedAt: '2026-09-24T10:00:00Z', comment: 'Mi opinión' }] }] }
    const result = summarizeReport(report)
    expect(result.totals.game_finished).toBe(5)
    expect(result.totals.game_interrupted).toBe(1)
    expect(result.totals).not.toHaveProperty('game_failed')
    expect(result.pages).toEqual([{ path: '/', count: 5 }, { path: '/guide/', count: 2 }])
    expect(result.landings).toEqual([{ path: '/guide/', count: 3 }])
    expect(result.clientErrors).toBe(2)
    expect(result.serverErrors).toBe(2)
    expect(summarizeReport(report, false).totals.game_finished).toBe(6)
    expect(result.feedback).toHaveLength(1)
  })
  it('preserves empty days and sorts the history without mutating the report', () => {
    const report = { reports: ['2026-09-24', '2026-09-23'].map(day => ({ day, counters: [], feedback: [] })) }
    expect(summarizeReport(report).daily.map(row => row.day)).toEqual(['2026-09-23', '2026-09-24'])
    expect(report.reports[0].day).toBe('2026-09-24')
  })
  it('compares a period with the one before it only when retention covers both', () => {
    const report = { reports: Array.from({ length: 30 }, (_, i) => ({ day: `2026-10-${String(i + 1).padStart(2, '0')}`, counters: [], feedback: [] })).reverse() }
    const week = splitPeriod(report, 7)
    expect(week.current.reports.map(row => row.day)).toEqual(['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'])
    expect(week.previous.reports.at(-1).day).toBe('2026-10-23')
    expect(splitPeriod(report, 30).previous).toBeNull()
  })
  it('puts archived days before the live window, fills gaps and lets live days win', () => {
    const live = { generatedAt: 'now', reports: [{ day: '2026-12-24', counters: [], feedback: [] }, { day: '2026-12-23', counters: [{ event: 'visit', count: 1 }], feedback: [{ id: 'a' }] }] }
    const merged = mergeHistory(live, { days: [{ day: '2026-12-23', counters: [{ event: 'visit', count: 99 }] }, { day: '2026-12-20', counters: [{ event: 'visit', count: 4 }] }] })
    expect(merged.reports.map(row => row.day).sort()).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'])
    expect(summarizeReport(splitPeriod(merged, Infinity).current).totals.visit).toBe(5)
    expect(splitPeriod(merged, Infinity).previous).toBeNull()
    expect(mergeHistory(live, { days: [] }).reports).toEqual(live.reports)
  })
  it('draws long periods by week ending today or by calendar month without losing activity', () => {
    const days = length => Array.from({ length }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), visit: 1 }))
    expect(groupDaily(days(30))).toMatchObject({ unit: 'day', rows: { length: 30 } })
    const weeks = groupDaily(days(90))
    expect(weeks.unit).toBe('week')
    expect(weeks.rows.map(row => row.visit)).toEqual([6, ...Array(12).fill(7)])
    const months = groupDaily(days(365))
    expect(months.unit).toBe('month')
    expect(months.rows.map(row => row.visit)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
  })
  it('exports every counter by day and leaves opinions out of the CSV', () => {
    const csv = reportCsv({ reports: [
      { day: '2026-12-24', counters: [{ event: 'page_view', path: '/a"b', count: 2 }], feedback: [{ comment: 'OPINION', email: 'ana@ejemplo.es' }] },
      { day: '2026-12-23', counters: [{ event: 'visit', source: 'google', count: 3 }], feedback: [] },
    ] })
    const lines = csv.trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatch(/^"day";"event";"count";"source"/)
    expect(lines[1]).toMatch(/^"2026-12-23";"visit";"3";"google"/)
    expect(lines[2]).toContain('"/a""b"')
    expect(csv).not.toMatch(/OPINION|ana@/)
  })
  it('groups visit sources, invited joins and ratings', () => {
    const result = summarizeReport({ reports: [{ day: '2026-10-05', counters: [
      { event: 'visit', source: 'google', medium: 'organic', count: 4 },
      { event: 'visit', source: 'tiktok', medium: 'social', count: 2 },
      { event: 'visit', source: 'direct', medium: 'none', count: 1 },
      { event: 'player_joined', wasInvited: true, count: 3 }, { event: 'player_joined', wasInvited: false, count: 5 },
    ], feedback: [{ id: 'a', rating: 'good', receivedAt: '1' }, { id: 'b', rating: 'bad', receivedAt: '2' }, { id: 'c', kind: 'idea', receivedAt: '3' }] }] })
    expect(result.sources).toEqual([{ path: 'google', count: 4 }, { path: 'tiktok · social', count: 2 }, { path: 'direct', count: 1 }])
    expect(result.invitedJoins).toBe(3)
    expect(result.ratings).toEqual({ good: 1, okay: 0, bad: 1 })
  })
  it('averages weekdays over complete days, Monday first', () => {
    const daily = [{ day: '2026-11-02', game_finished: 4 }, { day: '2026-11-09', game_finished: 2 }, { day: '2026-11-08', game_finished: 6 }, { day: '2026-11-10', game_finished: 99 }]
    expect(weekdayAverages(daily, 'game_finished')).toEqual([3, null, null, null, null, null, 6])
  })
  it('drafts a reply to the address the player left, quoting their opinion', () => {
    const link = replyMailto({ email: 'ana@ejemplo.es', comment: 'Añadid modo & equipos' })
    expect(link.startsWith('mailto:ana@ejemplo.es?subject=')).toBe(true)
    const params = new URLSearchParams(link.split('?')[1])
    expect(params.get('subject')).toBe('Gracias por tu opinión sobre El Impostor')
    expect(params.get('body')).toContain('«Añadid modo & equipos»')
    expect([...params.keys()]).toEqual(['subject', 'body'])
  })
})
