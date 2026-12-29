import { describe, it, expect, vi } from 'vitest'
import { GameRoom } from '../src/GameRoom.js'

async function setup(category = 'animales') {
  const sockets = []
  let hydration
  const ctx = {
    blockConcurrencyWhile: fn => { hydration = fn() },
    getWebSockets: () => sockets,
    storage: { get: vi.fn(), put: vi.fn(), setAlarm: vi.fn(), deleteAlarm: vi.fn(), deleteAll: vi.fn() },
  }
  const room = new GameRoom(ctx, {})
  await hydration
  await room.fetch(new Request(`https://room/claim?code=TEST&category=${category}`))
  const send = (ws, type, payload = {}) => room.webSocketMessage(ws, JSON.stringify({ type, payload }))
  async function join(id, name = id, existingWs) {
    let attachment
    const ws = existingWs || { send: vi.fn(), close: vi.fn(), serializeAttachment: v => { attachment = v }, deserializeAttachment: () => attachment }
    sockets.push(ws)
    await send(ws, 'JOIN', { name, playerId: id, code: 'TEST' })
    return ws
  }
  return { room, ctx, sockets, send, join }
}

function messages(ws, type) { return ws.send.mock.calls.map(([raw]) => JSON.parse(raw)).filter(m => m.type === type) }
async function trio() {
  const game = await setup()
  game.players = await Promise.all(['Ana', 'Bruno', 'Clara'].map(id => game.join(id)))
  await game.send(game.players[1], 'READY')
  await game.send(game.players[2], 'READY')
  return game
}

// A random player opens each round: rotate the seats so they act in turn order.
function inTurnOrder(room, seats) {
  const first = room.state.activePlayerIdx
  return [...seats.slice(first), ...seats.slice(0, first)]
}

describe('room flow and private roles', () => {
  it('records a single interruption when a started game empties, without changing game timers or exposing metadata', async () => {
    const { room, players, send, ctx } = await trio()
    const record = vi.spyOn(room, '_record')
    await send(players[0], 'START_GAME')
    await room.alarm(); await room.alarm()
    const alarms = ctx.storage.setAlarm.mock.calls.length
    for (const ws of players) await room.webSocketClose(ws)
    room._broadcast()
    expect(record.mock.calls.filter(([event]) => event === 'game_interrupted')).toHaveLength(1)
    expect(ctx.storage.setAlarm).toHaveBeenCalledTimes(alarms)
    expect(room._publicState()).not.toHaveProperty('engagement')
  })
  it('only the creator can withdraw campaign attribution and it stays removed after reconnect', async () => {
    const { room, players, send, join } = await trio()
    const consent = {version:1,decision:'accepted',at:Date.now()}
    Object.assign(room.state.engagement, {consent, attribution:{source:'instagram',campaign:'private'},wasInvited:true})
    expect(room.state.engagement.attributionOwnerId).toBe('Ana')
    await send(players[1], 'MEASUREMENT_PREFERENCE', {enabled:false,playerId:'Ana'})
    expect(room.state.engagement.consent).toEqual(consent)
    await send(players[0], 'MEASUREMENT_PREFERENCE', {enabled:false})
    expect(room.state.engagement.consent).toBeNull()
    expect(room.state.engagement.attribution.source).toBe('unattributed')
    expect(room.state.engagement.wasInvited).toBe(false)
    await join('Ana')
    expect(room.state.engagement.consent).toBeNull()
    expect(room._publicState()).not.toHaveProperty('engagement')
  })

  it('a creator reconnect without consent removes old attribution and expired receipts never attribute counts', async () => {
    const { room, join, ctx } = await trio()
    Object.assign(room.state.engagement, {consent:{version:1,decision:'accepted',at:Date.now()}, attribution:{source:'instagram'}})
    await join('Ana')
    expect(room.state.engagement.consent).toBeNull()
    const requests = [], tasks = []
    ctx.waitUntil = task => tasks.push(task)
    room.env.ENGAGEMENT = {idFromName: v => v, get: () => ({fetch: async request => {requests.push(await request.json());return new Response('{}')}})}
    Object.assign(room.state.engagement, {consent:{version:1,decision:'accepted',at:1}, attribution:{source:'instagram'}})
    room._record('game_started',crypto.randomUUID())
    await Promise.all(tasks)
    expect(requests[0].data.attribution).toEqual({source:'unattributed'})
  })

  it('broadcasts a chosen avatar, ignores spoofed player IDs and preserves it across reconnect and replay', async () => {
    const {room, players, send, join} = await trio()
    await send(players[1], 'UPDATE_AVATAR', {playerId:'Ana', avatarId:0})
    expect(room.state.players.find(p => p.id === 'Bruno').avatarId).toBe(0)
    const before = room.state.players.find(p => p.id === 'Ana').avatarId
    for (const ws of players) expect(messages(ws, 'STATE').at(-1).payload.players.find(p => p.id === 'Bruno').avatarId).toBe(0)
    const rejoined = await join('Bruno')
    expect(messages(rejoined, 'STATE').at(-1).payload.players.find(p => p.id === 'Bruno').avatarId).toBe(0)
    expect(room.state.players.find(p => p.id === 'Ana').avatarId).toBe(before)
    await send(players[0], 'START_GAME')
    await send(rejoined, 'UPDATE_AVATAR', {avatarId:11})
    expect(room.state.players.find(p => p.id === 'Bruno').avatarId).toBe(0)
    await room.alarm(); await room.alarm()
    for (const [i, ws] of inTurnOrder(room, [players[0], rejoined, players[2]]).entries()) {
      await send(ws, 'SUBMIT_WORD', {word:`Pista${i}`})
    }
    await room.alarm()
    await send(players[0], 'BETWEEN_VOTE', {choice:'vote'})
    await send(rejoined, 'BETWEEN_VOTE', {choice:'vote'})
    await room.alarm()
    expect(room.state.phase).toBe('results')
    await send(rejoined, 'PLAY_AGAIN')
    expect(room.state.players.find(p => p.id === 'Bruno').avatarId).toBe(0)
  })

  it('rejects invalid avatar payloads and accepts a chosen avatar on initial join', async () => {
    const {room, players, send, join} = await trio()
    const initial = room.state
    for (const avatarId of [null, -1, 99, 1.5, '2', {}, true]) {
      await send(players[0], 'UPDATE_AVATAR', {avatarId})
      expect(room.state).toBe(initial)
    }
    const newcomer = await join('Diego')
    // A fresh room also accepts the portrait chosen before entry.
    const isolated = await setup()
    const ws = {send:vi.fn(), close:vi.fn(), serializeAttachment:vi.fn()}
    isolated.sockets.push(ws)
    await isolated.send(ws, 'JOIN', {name:'Elena', playerId:'Elena', code:'TEST', avatarId:11})
    expect(isolated.room.state.players[0].avatarId).toBe(11)
    expect(messages(newcomer, 'STATE').at(-1).payload).not.toHaveProperty('secretWord')
  })

  it('plays two rounds, preserves the clue history, reconnects and replays', async () => {
    const { room, players, send, join, ctx } = await trio()
    await send(players[0], 'START_GAME')
    expect(room.state.rules.wordCategories).toEqual(['animales'])
    expect(room.state.phase).toBe('countdown')
    const gameId = room.state.gameId
    expect(gameId).toBeTruthy()
    const end = room.state.timerEnd
    await send(players[0], 'START_GAME')
    expect(room.state.timerEnd).toBe(end)
    expect(room.state.gameId).toBe(gameId)
    await room.alarm()
    expect(room.state.phase).toBe('roleReveal')
    expect(room.state.timerEnd).toBeGreaterThan(Date.now())
    const roles = players.map(ws => messages(ws, 'ROLE').at(-1).payload)
    expect(roles.filter(role => role.isImpostor)).toHaveLength(1)
    expect(roles.find(role => role.isImpostor).word).toBeNull()
    for (const ws of players) {
      const message = messages(ws, 'STATE').at(-1)
      expect(message.serverNow).toBeGreaterThan(0)
      for (const key of ['impostorIdx', 'secretWord', 'hint', 'engagement']) expect(message.payload).not.toHaveProperty(key)
    }
    await room.alarm()
    expect(room.state.phase).toBe('playing')
    const rejoined = await join('Clara')
    expect(messages(rejoined, 'ROLE').at(-1).payload).toEqual(roles[2])
    await room.webSocketClose(players[2]) // a late close must not disconnect the replacement
    expect(room.state.players[2].connected).toBe(true)
    expect(room.sessions.get('Clara')).toBe(rejoined)
    players[2] = rejoined
    for (let round = 1; round <= 2; round++) {
      for (const [i, ws] of inTurnOrder(room, players).entries()) await send(ws, 'SUBMIT_WORD', {word: `Pista${round}${i}`})
      expect(room.state.phase).toBe('roundReview')
      await room.alarm()
      if (round === 1) {
        expect(room.state.phase).toBe('betweenRound')
        await send(players[0], 'BETWEEN_VOTE', {choice:'continue'})
        await send(players[1], 'BETWEEN_VOTE', {choice:'continue'})
        expect(room.state.currentRound).toBe(2)
      }
    }
    expect(room.state.phase).toBe('voting')
    expect(room.state.wordHistory).toHaveLength(6)
    const impostorId = room.state.players[room.state.impostorIdx].id
    for (const ws of players) {
      await send(ws, 'CAST_VOTE', {targetId:impostorId})
      await send(ws, 'CONFIRM_VOTE')
    }
    expect(room.state.phase).toBe('results')
    expect(room.state.result.found).toBe(true)
    expect(room.state.result.secretWord).toBeTruthy()
    expect(ctx.storage.deleteAlarm).toHaveBeenCalled()
    await send(players[1], 'PLAY_AGAIN')
    expect(room.state.phase).toBe('lobby')
    expect(room.state.players).toHaveLength(3)
    expect(room.state.rules.wordCategories).toEqual(['animales'])
    expect(room.state.gameId).toBeNull()
    expect(room.state.secretWord).toBeNull()
    expect(room.state.wordHistory).toEqual([])
  })

  it('does not move deadlines or reset play after rejected or stale actions', async () => {
    const {room, players, ctx, send} = await trio()
    await send(players[0], 'START_GAME')
    await room.alarm(); await room.alarm()
    const state = room.state
    ctx.storage.setAlarm.mockClear()
    const [active, next] = inTurnOrder(room, players)
    await send(next, 'SUBMIT_WORD', {word:'No es mi turno'})
    await send(active, 'SUBMIT_WORD', {word:'   '})
    await send(players[0], 'BETWEEN_VOTE', {choice:'continue'})
    await send(players[0], 'PLAY_AGAIN')
    await send(players[0], 'BACK_TO_LOBBY')
    expect(room.state).toBe(state)
    expect(ctx.storage.setAlarm).not.toHaveBeenCalled()
  })

  it('rejects invalid names and joiners during play, without public broadcasts to them', async () => {
    const {room, players, join, sockets, send} = await trio()
    const invalid = await join('invalid', 'x')
    expect(messages(invalid, 'ERROR').at(-1).payload.message).toContain('2 a 16')
    await send(players[0], 'START_GAME')
    const late = await join('late', 'Diego')
    expect(messages(late, 'ERROR').at(-1).payload).toMatchObject({ reason: 'game_in_progress' })
    expect(messages(late, 'ERROR').at(-1).payload.message).toContain('sala de espera')
    room._broadcast()
    expect(messages(invalid, 'STATE')).toHaveLength(0)
    expect(messages(late, 'STATE')).toHaveLength(0)
    expect(sockets).toHaveLength(5)
  })

  it('echoes monotonic ping identifiers with authoritative time', async () => {
    const {players, send} = await trio()
    await send(players[0], 'PING', {clientSentAt:1234})
    expect(messages(players[0], 'PONG').at(-1)).toEqual({type:'PONG', clientSentAt:1234, serverNow:expect.any(Number)})
  })

  it('validates the initial category and preserves it when a claimed room is reused', async () => {
    const {room} = await setup('not-real')
    expect(room.state.rules.wordCategories).toEqual(['all'])
    await room.fetch(new Request('https://room/claim?code=TEST&category=futbol'))
    expect(room.state.rules.wordCategories).toEqual(['all'])
  })
})

const owner = room => room.state.players.find(p => p.isOwner)?.id
async function toBetweenRound(game) {
  const { room, players, send } = game
  await send(players[0], 'START_GAME')
  await room.alarm(); await room.alarm()
  for (const [i, ws] of inTurnOrder(room, players).entries()) await send(ws, 'SUBMIT_WORD', { word: `Pista${i}` })
  await room.alarm()
}

describe('reliability', () => {
  it('a between-round deadline moves a silent group to the vote', async () => {
    const game = await trio()
    const { room, ctx } = game
    await toBetweenRound(game)
    expect(room.state.phase).toBe('betweenRound')
    expect(room.state.timerEnd).toBeGreaterThan(Date.now())
    expect(ctx.storage.setAlarm).toHaveBeenLastCalledWith(room.state.timerEnd)
    await room.alarm()
    expect(room.state.phase).toBe('voting')
    expect(room.state.timerEnd).toBeNull()
    expect(ctx.storage.setAlarm).toHaveBeenLastCalledWith(room.state.votingTimerEnd)
  })

  it('a player who drops after the others chose completes the between-round decision', async () => {
    const game = await trio()
    const { room, players, send } = game
    await toBetweenRound(game)
    await send(players[0], 'BETWEEN_VOTE', { choice: 'vote' })
    await send(players[1], 'BETWEEN_VOTE', { choice: 'continue' })
    expect(room.state.phase).toBe('betweenRound')
    await room.webSocketClose(players[2])
    expect(room.state.phase).toBe('voting')
    expect(room.state.votingTimerEnd).toBeGreaterThan(Date.now())
  })

  it('keeps the host through a brief drop and hands the role over only after the grace period', async () => {
    const { room, players, join } = await trio()
    await room.webSocketClose(players[0]) // e.g. switching apps to share the invite
    expect(owner(room)).toBe('Ana')
    await join('Diego')
    expect(owner(room)).toBe('Ana')
    await join('Ana')
    await room.alarm()
    expect(owner(room)).toBe('Ana')
    await room.webSocketClose(room.sessions.get('Ana'))
    await room.alarm()
    expect(owner(room)).toBe('Bruno')
    expect(room.state.players.find(p => p.id === 'Ana').connected).toBe(false)
  })

  it('an explicit leave frees the lobby seat and passes the host role at once', async () => {
    const { room, players, send, join } = await trio()
    await send(players[0], 'LEAVE')
    expect(room.state.players.map(p => p.id)).toEqual(['Bruno', 'Clara'])
    expect(owner(room)).toBe('Bruno')
    await room.webSocketClose(players[0]) // the socket closing afterwards changes nothing
    expect(room.state.players).toHaveLength(2)
    // The last host leaving: a returning player takes the role at once.
    await room.webSocketClose(room.sessions.get('Clara'))
    await send(room.sessions.get('Bruno'), 'LEAVE')
    expect(owner(room)).toBeUndefined()
    await join('Clara')
    expect(owner(room)).toBe('Clara')
  })

  it('play again keeps the current host', async () => {
    const game = await trio()
    const { room, players, send } = game
    await toBetweenRound(game)
    await room.alarm(); await room.alarm()
    expect(room.state.phase).toBe('results')
    room.state = { ...room.state, players: room.state.players.map(p => ({ ...p, isOwner: p.id === 'Clara' })) }
    await send(players[1], 'PLAY_AGAIN')
    expect(room.state.phase).toBe('lobby')
    expect(owner(room)).toBe('Clara')
  })

  it('expires an empty room so old links and codes do not live forever', async () => {
    const { room, players, join, ctx } = await trio()
    for (const ws of players) await room.webSocketClose(ws)
    expect(ctx.storage.setAlarm.mock.calls.at(-1)[0]).toBeGreaterThan(Date.now() + 29 * 60 * 1000)
    await room.alarm()
    expect(ctx.storage.deleteAll).toHaveBeenCalled()
    expect(room.state).toBeNull()
    const again = await join('Ana')
    expect(messages(again, 'ERROR').at(-1).payload.reason).toBe('room_not_found')
  })

  it('claims a code in one step and reuses only abandoned rooms', async () => {
    const { room } = await setup()
    const claim = async () => (await (await room.fetch(new Request('https://room/claim?code=TEST'))).json()).claimed
    expect(await claim()).toBe(false)
    room.state.updatedAt = Date.now() - 31 * 60 * 1000
    expect(await claim()).toBe(true)
    expect(await claim()).toBe(false)
  })

  it('answers plain keepalive pings and records server errors before rethrowing', async () => {
    const { room, players } = await trio()
    await room.webSocketMessage(players[0], 'ping')
    expect(players[0].send).toHaveBeenLastCalledWith('pong')
    const recorded = vi.spyOn(room, '_recordServerError').mockImplementation(() => {})
    vi.spyOn(room, '_handleAlarm').mockRejectedValue(new Error('boom'))
    await expect(room.alarm()).rejects.toThrow('boom')
    expect(recorded).toHaveBeenCalledWith('alarm_failed', expect.any(Error))
  })
})

describe('waiting for a game in progress', () => {
  // A newcomer whose client can wait; `enter` sends the JOIN again on the same socket.
  async function arrive({ sockets, send }, id) {
    let attachment
    const ws = { send: vi.fn(), close: vi.fn(), serializeAttachment: v => { attachment = v }, deserializeAttachment: () => attachment }
    sockets.push(ws)
    ws.enter = () => send(ws, 'JOIN', { name: id, playerId: id, code: 'TEST', canWait: true })
    await ws.enter()
    return ws
  }
  const received = ws => ws.send.mock.calls.map(([raw]) => JSON.parse(raw).type)
  async function finish({ room, players, send }) {
    for (const ws of players) {
      await send(ws, 'CAST_VOTE', { targetId: 'Ana' })
      await send(ws, 'CONFIRM_VOTE')
    }
    expect(room.state.phase).toBe('results')
  }
  async function inResults() {
    const game = await trio()
    await toBetweenRound(game)
    await game.room.alarm()
    await finish(game)
    return game
  }

  it('holds a newcomer without a seat, a turn or any game information, then lets them join', async () => {
    const game = await trio()
    const { room, players, send } = game
    const rejected = vi.spyOn(room, '_recordJoinRejected')
    await send(players[0], 'START_GAME')
    const diego = await arrive(game, 'Diego')
    await room.alarm(); await room.alarm()
    for (const type of ['READY', 'SUBMIT_WORD', 'CAST_VOTE', 'PLAY_AGAIN', 'LEAVE']) await send(diego, type, { word: 'Hola', targetId: 'Ana' })
    for (const [i, ws] of inTurnOrder(room, players).entries()) await send(ws, 'SUBMIT_WORD', { word: `Pista${i}` })
    await room.alarm(); await room.alarm()
    await finish(game)
    expect(room.state.players.map(p => p.id)).toEqual(['Ana', 'Bruno', 'Clara'])
    expect(room.state.wordHistory.map(w => w.playerId).sort()).toEqual(['Ana', 'Bruno', 'Clara'])
    expect(diego.send.mock.calls).toEqual([[JSON.stringify({ type: 'WAITING', payload: {} })]])
    expect(diego.close).not.toHaveBeenCalled()

    await send(players[1], 'PLAY_AGAIN')
    expect(received(diego)).toEqual(['WAITING', 'LOBBY_OPEN'])
    await diego.enter()
    expect(room.state.players.map(p => p.id)).toEqual(['Ana', 'Bruno', 'Clara', 'Diego'])
    expect(owner(room)).toBe('Ana')
    expect(received(diego)).toEqual(['WAITING', 'LOBBY_OPEN', 'STATE'])
    expect(rejected).not.toHaveBeenCalled()
  })

  it('also opens when the host returns to the lobby, but not for someone who stopped waiting', async () => {
    const game = await inResults()
    const { room, ctx, players, send, sockets } = game
    const diego = await arrive(game, 'Diego')
    const elena = await arrive(game, 'Elena')
    ctx.storage.setAlarm.mockClear()
    await room.webSocketClose(elena)
    sockets.splice(sockets.indexOf(elena), 1)
    expect(ctx.storage.setAlarm).not.toHaveBeenCalled()
    await send(players[0], 'BACK_TO_LOBBY')
    expect(received(diego)).toEqual(['WAITING', 'LOBBY_OPEN'])
    expect(received(elena)).toEqual(['WAITING'])
    expect(room.state.players).toHaveLength(3)
  })

  it('still finds the people waiting after the room hibernates', async () => {
    const game = await inResults()
    const diego = await arrive(game, 'Diego')
    let hydration
    const woken = new GameRoom({ ...game.ctx, blockConcurrencyWhile: fn => { hydration = fn() }, storage: { ...game.ctx.storage, get: async () => game.room.state } }, {})
    await hydration
    expect([...woken.sessions.keys()]).toEqual(['Ana', 'Bruno', 'Clara'])
    await woken.webSocketMessage(game.players[0], JSON.stringify({ type: 'PLAY_AGAIN' }))
    expect(received(diego)).toEqual(['WAITING', 'LOBBY_OPEN'])
  })

  it('rejects once, with the reason, whoever finds the room full or gone after waiting', async () => {
    const game = await inResults()
    const { room, players, send } = game
    const rejected = vi.spyOn(room, '_recordJoinRejected')
    room.state.rules.maxPlayers = 4
    const [diego, elena, fran] = [await arrive(game, 'Diego'), await arrive(game, 'Elena'), await arrive(game, 'Fran')]
    await send(players[0], 'PLAY_AGAIN')
    await diego.enter()
    await elena.enter()
    expect(messages(elena, 'ERROR').at(-1).payload.reason).toBe('room_full')
    expect(elena.close).toHaveBeenCalled()
    room.state = null
    await fran.enter()
    expect(messages(fran, 'ERROR').at(-1).payload.reason).toBe('room_not_found')
    expect(rejected.mock.calls).toEqual([['room_full'], ['room_not_found']])
  })

  it('reopens abandoned results for whoever waits, after the grace period', async () => {
    const game = await inResults()
    const { room, ctx, players } = game
    for (const ws of players) await room.webSocketClose(ws)
    expect(ctx.storage.setAlarm.mock.calls.at(-1)[0]).toBeGreaterThan(Date.now() + 25 * 60 * 1000)
    const diego = await arrive(game, 'Diego')
    expect(ctx.storage.setAlarm.mock.calls.at(-1)[0]).toBeLessThanOrEqual(Date.now() + 20000)
    // Giving up restores the full lifetime, so the group can still come back.
    await room.webSocketClose(diego)
    expect(ctx.storage.setAlarm.mock.calls.at(-1)[0]).toBeGreaterThan(Date.now() + 25 * 60 * 1000)

    const elena = await arrive(game, 'Elena')
    await room.alarm()
    expect(ctx.storage.deleteAll).not.toHaveBeenCalled()
    expect(received(elena)).toEqual(['WAITING', 'LOBBY_OPEN'])
    await elena.enter()
    expect(room.state.players).toMatchObject([{ id: 'Elena', isOwner: true }])
  })
})

describe('custom words and big rooms', () => {
  it('lets only the host set private custom words and plays from them', async () => {
    const { room, players, send } = await trio()
    await send(players[1], 'SET_CUSTOM_WORDS', { words: ['Hackeo'], only: true })
    expect(room.state.rules.customWordCount).toBeUndefined()
    await send(players[0], 'SET_CUSTOM_WORDS', { words: [' Pizza con piña ', 'pizza con piña', 'x', 'El profe'], only: true })
    expect(room.state.customWords).toEqual(['Pizza con piña', 'El profe'])
    expect(room.state.rules).toMatchObject({ customWordCount: 2, customWordsOnly: true })
    const broadcast = messages(players[1], 'STATE').at(-1).payload
    expect(broadcast).not.toHaveProperty('customWords')
    expect(JSON.stringify(broadcast)).not.toContain('El profe')
    await send(players[0], 'START_GAME')
    expect(['Pizza con piña', 'El profe']).toContain(room.state.secretWord)
    expect(room.state.hint).toBeNull()
  })

  it('does not repeat a word in the room until all have been played, nor twice in a row', async () => {
    const { room, players, send } = await trio() // 'animales' has 20 words
    const played = []
    for (let game = 0; game < 40; game++) {
      await send(players[1], 'READY')
      await send(players[2], 'READY')
      await send(players[0], 'START_GAME')
      played.push(room.state.secretWord)
      expect(messages(players[1], 'STATE').at(-1).payload).not.toHaveProperty('usedWords')
      room.state.phase = 'results'
      await send(players[0], 'PLAY_AGAIN')
    }
    expect(new Set(played.slice(0, 20)).size).toBe(20)
    expect(new Set(played).size).toBe(20)
    expect(played.every((word, i) => word !== played[i - 1])).toBe(true)
  })

  it('keeps dealing when a room only has one custom word', async () => {
    const { room, players, send } = await trio()
    await send(players[0], 'SET_CUSTOM_WORDS', { words: ['Hackeo'], only: true })
    for (let game = 0; game < 3; game++) expect(room._pickWordPair().word).toBe('Hackeo')
    room.state.usedWords = ['Hackeo']
    expect(room._pickWordPair().word).toBe('Hackeo')
  })

  it('caps rooms at 16 players', async () => {
    const { room, players, send } = await trio()
    await send(players[0], 'UPDATE_RULES', { rules: { maxPlayers: 40 } })
    expect(room.state.rules.maxPlayers).toBe(16)
  })
})
