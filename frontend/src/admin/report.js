export function isVerification(row) {
  return row.source === 'verification' || row.medium === 'qa' ||
    /^(activation_|consent_check_)/.test(row.campaign || '')
}

export function summarizeReport(report, excludeTests = true) {
  const totals = {}, pages = new Map(), landings = new Map(), errors = new Map(), sources = new Map(), waitlist = {}
  const daily = [], feedback = []
  let invitedJoins = 0
  for (const day of [...report.reports].sort((a, b) => a.day.localeCompare(b.day))) {
    const counts = {}
    feedback.push(...day.feedback.map(item => ({ ...item, day: day.day })))
    for (const row of day.counters) {
      if (excludeTests && isVerification(row)) continue
      counts[row.event] = (counts[row.event] || 0) + row.count
      totals[row.event] = (totals[row.event] || 0) + row.count
      const increment = (map, key) => map.set(key, (map.get(key) || 0) + row.count)
      if (row.event === 'page_view') increment(pages, row.path || '/')
      if (row.event === 'visit') {
        increment(landings, row.landing || '/')
        increment(sources, ['none', 'organic', 'referral'].includes(row.medium || 'none') ? row.source || 'direct' : `${row.source || 'direct'} · ${row.medium}`)
      }
      if (row.event === 'player_joined' && row.wasInvited) invitedJoins += row.count
      if (row.event === 'app_waitlist') waitlist[row.method] = (waitlist[row.method] || 0) + row.count
      if (['create_failed', 'join_failed', 'client_error', 'server_error', 'join_rejected'].includes(row.event)) {
        const key = JSON.stringify([row.event, row.method || 'unknown', row.version, row.errorName, row.script, row.line, row.column])
        const value = errors.get(key) || { key, event: row.event, method: row.method || 'unknown', version: row.version, errorName: row.errorName, script: row.script, line: row.line, column: row.column, count: 0 }
        errors.set(key, { ...value, count: value.count + row.count })
      }
    }
    daily.push({ day: day.day, ...counts })
  }
  const ranked = map => [...map].map(([path, count]) => ({ path, count })).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
  return { totals, daily, waitlist, pages: ranked(pages), landings: ranked(landings), sources: ranked(sources), invitedJoins,
    ratings: Object.fromEntries(['good', 'okay', 'bad'].map(rating => [rating, feedback.filter(item => item.rating === rating).length])),
    errors: [...errors.values()].sort((a, b) => b.count - a.count),
    feedback: feedback.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    // Do not add server rejections to client reports: the same attempt can generate both.
    clientErrors: (totals.create_failed || 0) + (totals.join_failed || 0) + (totals.client_error || 0),
    serverErrors: (totals.server_error || 0) + (totals.join_rejected || 0),
    javascriptErrors: [...errors.values()].filter(row => row.event === 'client_error' && ['script_error', 'unhandled_rejection'].includes(row.method)).reduce((sum, row) => sum + row.count, 0),
    disconnections: [...errors.values()].filter(row => row.event === 'client_error' && row.method === 'socket_disconnected').reduce((sum, row) => sum + row.count, 0),
  }
}

// Adds the archived days (counters only) before the live 30-day window, filling the days without activity.
export function mergeHistory(report, { days }) {
  const live = report.reports.map(row => row.day).sort()[0]
  const archived = new Map(days.filter(row => row.day < live).map(row => [row.day, row.counters]))
  const older = []
  for (let time = Date.parse([...archived.keys()].sort()[0]); time < Date.parse(live); time += 86400000) {
    const day = new Date(time).toISOString().slice(0, 10)
    older.push({ day, counters: archived.get(day) || [], feedback: [] })
  }
  return { ...report, hasHistory: true, reports: [...older, ...report.reports] }
}

// Long periods are drawn by week or calendar month; daily values stay in the table and the CSV.
export function groupDaily(daily) {
  if (daily.length <= 31) return { unit: 'day', rows: daily }
  const unit = daily.length <= 180 ? 'week' : 'month'
  const groups = new Map()
  daily.forEach((row, i) => {
    // Weeks are blocks of seven days that end today, so the last bar is always comparable.
    const key = unit === 'month' ? row.day.slice(0, 7) : Math.floor((daily.length - 1 - i) / 7)
    const group = groups.get(key) || { day: row.day }
    for (const [event, count] of Object.entries(row)) if (event !== 'day') group[event] = (group[event] || 0) + count
    groups.set(key, group)
  })
  return { unit, rows: [...groups.values()] }
}

const CSV_COLUMNS = ['event', 'count', 'source', 'medium', 'campaign', 'content', 'landing', 'path', 'method', 'wasInvited', 'phase', 'version', 'errorName', 'script', 'line', 'column']
// Semicolons and a BOM open directly in columns in a Spanish Excel. Opinions are left out: they expire after 30 days.
export function reportCsv(report) {
  const cell = value => `"${String(value ?? '').replaceAll('"', '""')}"`
  const rows = [...report.reports].sort((a, b) => a.day.localeCompare(b.day))
    .flatMap(({ day, counters }) => counters.map(row => [day, ...CSV_COLUMNS.map(key => row[key])]))
  return `\ufeff${[['day', ...CSV_COLUMNS], ...rows].map(row => row.map(cell).join(';')).join('\r\n')}\r\n`
}

// The dashboard reads the available days once and compares each period with the one before it.
export function splitPeriod(report, days) {
  const sorted = [...report.reports].sort((a, b) => a.day.localeCompare(b.day))
  const previous = sorted.length >= days * 2 ? sorted.slice(-days * 2, -days) : null
  return { current: { ...report, reports: sorted.slice(-days) }, previous: previous && { ...report, reports: previous } }
}

// Average per weekday (Monday first) over complete days only; today is still in progress.
export function weekdayAverages(daily, event) {
  const sums = Array.from({ length: 7 }, () => ({ total: 0, days: 0 }))
  for (const row of daily.slice(0, -1)) {
    const bucket = sums[(new Date(`${row.day}T12:00:00Z`).getUTCDay() + 6) % 7]
    bucket.total += row[event] || 0; bucket.days++
  }
  return sums.map(({ total, days }) => days ? total / days : null)
}

export const sourceLabels = { direct: 'Directo', google: 'Google', bing: 'Bing', referral: 'Otras webs', unattributed: 'Sin atribución' }

export const errorLabels = {
  create_failed: 'Creación de sala (navegador)', join_failed: 'Entrada fallida (navegador)',
  client_error: 'Incidencia de navegador', server_error: 'Error de servidor', join_rejected: 'Entrada rechazada (servidor)',
  timeout: 'Tiempo de espera agotado', rejected: 'Entrada rechazada', network: 'Red',
  script_error: 'Error de JavaScript', unhandled_rejection: 'Operación no completada',
  socket_disconnected: 'Conexión interrumpida', room_not_found: 'Sala no encontrada', room_full: 'Sala llena',
  game_in_progress: 'Partida ya iniciada', invalid_join: 'Datos de entrada inválidos',
  room_capacity: 'No quedan códigos disponibles', room_create_failed: 'Error al crear sala',
  websocket_open_failed: 'Error al abrir conexión', reconnect_timeout: 'Reconexión lenta',
  message_failed: 'Error al procesar una acción', alarm_failed: 'Error en un temporizador', unknown: 'Sin detalle',
}

export const feedbackLabels = {
  rating: 'Valoración', problem: 'Problema', idea: 'Idea', words: 'Palabras', exit: 'Salida de sala',
  good: 'Bien', okay: 'Regular', bad: 'Mal', connection: 'Conexión', rules: 'Reglas', pace: 'Ritmo',
  missing_players: 'Faltan jugadores', just_looking: 'Solo miraba', other: 'Otro',
}

// Opens the owner's mail app with a ready-to-edit thank-you; cleanEmail keeps the address mailto-safe.
export function replyMailto(item) {
  const quoted = item.comment ? `\n\nNos escribiste:\n«${item.comment}»` : ''
  const body = `¡Hola!\n\nMuchas gracias por tu opinión sobre El Impostor. Te escribo para contarte que ya lo hemos tenido en cuenta: \n\nPuedes probarlo en https://juegoimpostor.app${quoted}\n\nUn saludo,\nJavier`
  return `mailto:${item.email}?subject=${encodeURIComponent('Gracias por tu opinión sobre El Impostor')}&body=${encodeURIComponent(body)}`
}
