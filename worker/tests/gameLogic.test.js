// worker/tests/gameLogic.test.js
import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  applyJoin, applyReady, applyUpdateRules, applyStartGame,
  applySubmitWord, applyBetweenVote, applyCastVote,
  applyConfirmVote, computeResult, startRound, WORD_CATEGORY_IDS,
} from '../src/gameLogic.js'
import words from '../src/words.json'
import { WORD_CATEGORIES as FRONTEND_WORD_CATEGORIES } from '../../frontend/src/wordCategories.js'

const makeState = (overrides = {}) => ({
  code: 'TEST',
  phase: 'lobby',
  players: [],
  rules: {
    turnTime: 30,
    roundsBeforeVote: 2,
    maxPlayers: 8,
    imposterHasHint: true,
    wordCategories: ['all'],
  },
  impostorIdx: null,
  secretWord: null,
  hint: null,
  activePlayerIdx: null,
  currentRound: null,
  wordHistory: [],
  votes: {},
  confirmedVotes: [],
  timerEnd: null,
  votingTimerEnd: null,
  betweenRoundVotes: { continue: [], vote: [] },
  result: null,
  ...overrides,
})

const makePlayer = (id, name, overrides = {}) => ({
  id, name, connected: true, ready: false, isOwner: false, ...overrides,
})

// ────────────────────────────────────────────────────────────────
// applyJoin
// ────────────────────────────────────────────────────────────────
describe('applyJoin', () => {
  it('adds the first player and makes them owner', () => {
    const state = makeState()
    const next = applyJoin(state, { id: 'p1', name: 'Ana', isOwner: true })
    expect(next.players).toHaveLength(1)
    expect(next.players[0]).toMatchObject({ id: 'p1', name: 'Ana', isOwner: true, ready: false, connected: true })
  })

  it('adds a second player as non-owner', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { isOwner: true })] })
    const next = applyJoin(state, { id: 'p2', name: 'Bob', isOwner: false })
    expect(next.players).toHaveLength(2)
    expect(next.players[1].isOwner).toBe(false)
  })

  it('reconnects an existing player by id', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { connected: false })] })
    const next = applyJoin(state, { id: 'p1', name: 'Ana', isOwner: false })
    expect(next.players).toHaveLength(1)
    expect(next.players[0].connected).toBe(true)
  })

  it('does not mutate the input state', () => {
    const state = makeState()
    Object.freeze(state)
    Object.freeze(state.players)
    expect(() => applyJoin(state, { id: 'p1', name: 'Ana', isOwner: true })).not.toThrow()
  })
})

// ────────────────────────────────────────────────────────────────
// applyReady
// ────────────────────────────────────────────────────────────────
describe('applyReady', () => {
  it('marks the player as ready', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana')] })
    const next = applyReady(state, 'p1')
    expect(next.players[0].ready).toBe(true)
  })

  it('does not affect other players', () => {
    const state = makeState({
      players: [makePlayer('p1', 'Ana'), makePlayer('p2', 'Bob')],
    })
    const next = applyReady(state, 'p1')
    expect(next.players[1].ready).toBe(false)
  })

  it('ignores ready outside the lobby', () => {
    const state = makeState({ phase: 'playing', players: [makePlayer('p1', 'Ana')] })
    const next = applyReady(state, 'p1')
    expect(next.players[0].ready).toBe(false)
  })
})

// ────────────────────────────────────────────────────────────────
// applyUpdateRules
// ────────────────────────────────────────────────────────────────
describe('applyUpdateRules', () => {
  it('merges new rule values', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { isOwner: true })] })
    const next = applyUpdateRules(state, { playerId: 'p1', rules: { turnTime: 45, wordCategories: ['animales', 'libros'] } })
    expect(next.rules.turnTime).toBe(45)
    expect(next.rules.wordCategories).toEqual(['animales', 'libros'])
    expect(next.rules.roundsBeforeVote).toBe(2) // unchanged
  })

  it('accepts legacy single-category updates', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { isOwner: true })] })
    const next = applyUpdateRules(state, { playerId: 'p1', rules: { wordCategory: 'streamers' } })
    expect(next.rules.wordCategories).toEqual(['streamers'])
  })

  it('uses all when a multi-category update includes all', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { isOwner: true })] })
    const next = applyUpdateRules(state, { playerId: 'p1', rules: { wordCategories: ['all', 'streamers'] } })
    expect(next.rules.wordCategories).toEqual(['all'])
  })

  it('ignores update from non-owner', () => {
    const state = makeState({ players: [makePlayer('p1', 'Ana', { isOwner: false })] })
    const next = applyUpdateRules(state, { playerId: 'p1', rules: { turnTime: 45 } })
    expect(next.rules.turnTime).toBe(30) // unchanged
  })

  it('sanitizes invalid rule values', () => {
    const state = makeState({
      players: [
        makePlayer('p1', 'Ana', { isOwner: true }),
        makePlayer('p2', 'Bob'),
        makePlayer('p3', 'Car'),
        makePlayer('p4', 'Dee'),
      ],
    })
    const next = applyUpdateRules(state, {
      playerId: 'p1',
      rules: {
        turnTime: 999,
        roundsBeforeVote: 0,
        maxPlayers: 2,
        imposterHasHint: 'yes',
        wordCategories: ['nope'],
      },
    })
    expect(next.rules.turnTime).toBe(60)
    expect(next.rules.roundsBeforeVote).toBe(1)
    expect(next.rules.maxPlayers).toBe(4)
    expect(next.rules.imposterHasHint).toBe(true)
    expect(next.rules.wordCategories).toEqual(['all'])
  })

  it('ignores rule updates outside the lobby', () => {
    const state = makeState({ phase: 'playing', players: [makePlayer('p1', 'Ana', { isOwner: true })] })
    const next = applyUpdateRules(state, { playerId: 'p1', rules: { turnTime: 45 } })
    expect(next.rules.turnTime).toBe(30)
  })
})

describe('words catalog', () => {
  it('keeps frontend and server category ids in sync', () => {
    expect(FRONTEND_WORD_CATEGORIES.map(category => category.id)).toEqual(WORD_CATEGORY_IDS)
  })

  it('uses only known categories and balanced enough pools', () => {
    const validCategories = new Set(WORD_CATEGORY_IDS.filter(id => id !== 'all'))
    const counts = {}
    const seen = new Set()
    for (const item of words) {
      expect(item.word).toBeTruthy()
      expect(item.hint).toBeTruthy()
      expect(validCategories.has(item.category)).toBe(true)
      expect(item.hint.split(/\s+/).length).toBeLessThanOrEqual(3)
      const key = `${item.category}:${item.word.toLocaleLowerCase('es')}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
      counts[item.category] = (counts[item.category] || 0) + 1
    }
    for (const category of validCategories) {
      expect(counts[category]).toBe(20)
    }
    expect(words).toHaveLength(420)
  })
})

// ────────────────────────────────────────────────────────────────
// applyStartGame
// ────────────────────────────────────────────────────────────────
describe('applyStartGame', () => {
  const threeReadyPlayers = [
    makePlayer('p1', 'Ana', { isOwner: true, ready: true }),
    makePlayer('p2', 'Bob', { ready: true }),
    makePlayer('p3', 'Car', { ready: true }),
  ]

  it('transitions phase to countdown', () => {
    const state = makeState({ players: threeReadyPlayers })
    const next = applyStartGame(state, { word: 'Playa', hint: 'Lugar de vacaciones' })
    expect(next.phase).toBe('countdown')
  })

  it('assigns secretWord, hint, and a valid impostorIdx', () => {
    const state = makeState({ players: threeReadyPlayers })
    const next = applyStartGame(state, { word: 'Playa', hint: 'Lugar de vacaciones' })
    expect(next.secretWord).toBe('Playa')
    expect(next.hint).toBe('Lugar de vacaciones')
    expect(next.impostorIdx).toBeGreaterThanOrEqual(0)
    expect(next.impostorIdx).toBeLessThan(3)
  })

  it('does not start with fewer than 3 players', () => {
    const state = makeState({ players: threeReadyPlayers.slice(0, 2) })
    const next = applyStartGame(state, { word: 'Playa', hint: 'Lugar de vacaciones' })
    expect(next.phase).toBe('lobby') // unchanged
  })

  it('does not start when not all players are ready', () => {
    const notAllReady = [
      makePlayer('p1', 'Ana', { isOwner: true, ready: true }),
      makePlayer('p2', 'Bob', { ready: true }),
      makePlayer('p3', 'Car', { ready: false }), // not ready
    ]
    const state = makeState({ players: notAllReady })
    const next = applyStartGame(state, { word: 'Playa', hint: 'Lugar de vacaciones' })
    expect(next.phase).toBe('lobby')
  })

  it('never assigns impostorIdx to a disconnected player slot', () => {
    // Ghost at index 0 is disconnected. impostor must always be one of p1, p2, p3.
    const players = [
      makePlayer('p0', 'Ghost', { connected: false, ready: false }),
      makePlayer('p1', 'Ana', { isOwner: true, ready: true }),
      makePlayer('p2', 'Bob', { ready: true }),
      makePlayer('p3', 'Car', { ready: true }),
    ]
    for (let i = 0; i < 30; i++) {
      const state = makeState({ players })
      const next = applyStartGame(state, { word: 'Playa', hint: 'Lugar de vacaciones' })
      const impostor = next.players[next.impostorIdx]
      expect(impostor.connected).toBe(true)
    }
  })
})

// ────────────────────────────────────────────────────────────────
// applySubmitWord
// ────────────────────────────────────────────────────────────────
describe('applySubmitWord', () => {
  const playingState = () => makeState({
    phase: 'playing',
    players: [
      makePlayer('p1', 'Ana'),
      makePlayer('p2', 'Bob'),
      makePlayer('p3', 'Car'),
    ],
    activePlayerIdx: 0,
    currentRound: 1,
    impostorIdx: 2,
    secretWord: 'Playa',
    hint: 'Lugar de vacaciones',
    rules: { turnTime: 30, roundsBeforeVote: 2, maxPlayers: 8, imposterHasHint: true, wordCategories: ['all'] },
  })

  it('adds the word to wordHistory', () => {
    const state = playingState()
    const next = applySubmitWord(state, { playerId: 'p1', word: 'arena' })
    expect(next.wordHistory).toHaveLength(1)
    expect(next.wordHistory[0]).toMatchObject({ playerId: 'p1', word: 'arena', round: 1 })
  })

  it('advances activePlayerIdx to the next player', () => {
    const state = playingState()
    const next = applySubmitWord(state, { playerId: 'p1', word: 'arena' })
    expect(next.activePlayerIdx).toBe(1)
  })

  it('moves to round review after all players speak and round < roundsBeforeVote', () => {
    let state = playingState()
    state = applySubmitWord(state, { playerId: 'p1', word: 'arena' })
    state = applySubmitWord(state, { playerId: 'p2', word: 'sol' })
    state = applySubmitWord(state, { playerId: 'p3', word: 'mar' })
    expect(state.phase).toBe('roundReview')
    expect(state.phaseAfterReview).toBe('betweenRound')
  })

  it('moves to round review before voting after all players speak and round >= roundsBeforeVote', () => {
    let state = playingState()
    state = { ...state, rules: { ...state.rules, roundsBeforeVote: 1 } }
    state = applySubmitWord(state, { playerId: 'p1', word: 'arena' })
    state = applySubmitWord(state, { playerId: 'p2', word: 'sol' })
    state = applySubmitWord(state, { playerId: 'p3', word: 'mar' })
    expect(state.phase).toBe('roundReview')
    expect(state.phaseAfterReview).toBe('voting')
  })

  it('ignores submission from wrong player', () => {
    const state = playingState()
    const next = applySubmitWord(state, { playerId: 'p2', word: 'sol' })
    expect(next.wordHistory).toHaveLength(0)
    expect(next.activePlayerIdx).toBe(0)
  })

  it('ignores submission outside the playing phase', () => {
    const state = { ...playingState(), phase: 'betweenRound' }
    const next = applySubmitWord(state, { playerId: 'p1', word: 'arena' })
    expect(next.wordHistory).toHaveLength(0)
  })

  it('skips disconnected players in the turn order', () => {
    const state = playingState()
    const withDisconnected = {
      ...state,
      players: [
        makePlayer('p1', 'Ana'),
        makePlayer('p2', 'Bob', { connected: false }),
        makePlayer('p3', 'Car'),
      ],
    }
    const next = applySubmitWord(withDisconnected, { playerId: 'p1', word: 'arena' })
    expect(next.activePlayerIdx).toBe(2)
  })
})

// ────────────────────────────────────────────────────────────────
// startRound
// ────────────────────────────────────────────────────────────────
describe('startRound', () => {
  afterEach(() => vi.restoreAllMocks())
  const seated = (offline = []) => makeState({
    players: ['p1', 'p2', 'p3', 'p4'].map(id => makePlayer(id, id, { connected: !offline.includes(id) })),
  })
  const starts = (state, random) => {
    vi.spyOn(Math, 'random').mockReturnValue(random)
    return startRound(state, 1)
  }
  // Plays the open round to its end and returns who spoke, in order.
  const speakers = state => {
    while (state.phase === 'playing') {
      state = applySubmitWord(state, { playerId: state.players[state.activePlayerIdx].id, word: 'pista' })
    }
    expect(state.phase).toBe('roundReview')
    return state.wordHistory.map(entry => entry.playerId)
  }

  it('can open with any connected player and never with one who left', () => {
    expect([0, 0.25, 0.5, 0.75].map(r => starts(seated(), r).activePlayerIdx)).toEqual([0, 1, 2, 3])
    expect([0, 0.34, 0.99].map(r => starts(seated(['p1']), r).activePlayerIdx)).toEqual([1, 2, 3])
  })

  it('goes round the table so everyone speaks exactly once', () => {
    expect(speakers(starts(seated(), 0.5))).toEqual(['p3', 'p4', 'p1', 'p2'])
    expect(speakers(starts(seated(), 0.99))).toEqual(['p4', 'p1', 'p2', 'p3'])
    expect(speakers(starts(seated(['p1']), 0.99))).toEqual(['p4', 'p2', 'p3'])
  })

  it('ends the round once even if whoever opened it disconnects or comes back', () => {
    let state = starts(seated(), 0.5)
    state = applySubmitWord(state, { playerId: 'p3', word: 'pista' })
    const offline = { ...state, players: state.players.map(p => p.id === 'p3' ? { ...p, connected: false } : p) }
    expect(speakers(offline)).toEqual(['p3', 'p4', 'p1', 'p2'])
    expect(speakers(state)).toEqual(['p3', 'p4', 'p1', 'p2'])
  })

  it('finishes rounds that were already running without a recorded starter', () => {
    const { roundStarterIdx, ...running } = { ...seated(['p1']), phase: 'playing', currentRound: 1, activePlayerIdx: 1 }
    expect(speakers(running)).toEqual(['p2', 'p3', 'p4'])
  })
})

// ────────────────────────────────────────────────────────────────
// applyBetweenVote
// ────────────────────────────────────────────────────────────────
describe('applyBetweenVote', () => {
  const betweenState = () => makeState({
    phase: 'betweenRound',
    players: [makePlayer('p1', 'Ana'), makePlayer('p2', 'Bob'), makePlayer('p3', 'Car')],
    currentRound: 1,
    betweenRoundVotes: { continue: [], vote: [] },
    rules: { turnTime: 30, roundsBeforeVote: 2, maxPlayers: 8, imposterHasHint: true, wordCategories: ['all'] },
    impostorIdx: 2,
    secretWord: 'Playa',
    hint: 'Lugar',
    wordHistory: [],
  })

  it('records a vote', () => {
    const state = betweenState()
    const next = applyBetweenVote(state, { playerId: 'p1', choice: 'continue' })
    expect(next.betweenRoundVotes.continue).toContain('p1')
  })

  it('transitions to playing when majority votes continue', () => {
    let state = betweenState()
    state = applyBetweenVote(state, { playerId: 'p1', choice: 'continue' })
    state = applyBetweenVote(state, { playerId: 'p2', choice: 'continue' })
    expect(state.phase).toBe('playing')
    expect(state.currentRound).toBe(2)
    expect(state.players[state.activePlayerIdx]).toBeTruthy()
    expect(state.roundStarterIdx).toBe(state.activePlayerIdx)
    expect(state.betweenRoundVotes).toEqual({ continue: [], vote: [] })
  })

  it('transitions to voting when majority votes vote', () => {
    let state = betweenState()
    state = applyBetweenVote(state, { playerId: 'p1', choice: 'vote' })
    state = applyBetweenVote(state, { playerId: 'p2', choice: 'vote' })
    expect(state.phase).toBe('voting')
  })

  it('ignores between-round votes outside the betweenRound phase', () => {
    const state = { ...betweenState(), phase: 'playing' }
    const next = applyBetweenVote(state, { playerId: 'p1', choice: 'vote' })
    expect(next.phase).toBe('playing')
    expect(next.betweenRoundVotes).toEqual({ continue: [], vote: [] })
  })
})

// ────────────────────────────────────────────────────────────────
// applyCastVote + applyConfirmVote
// ────────────────────────────────────────────────────────────────
describe('applyCastVote', () => {
  const votingState = () => makeState({
    phase: 'voting',
    players: [makePlayer('p1', 'Ana'), makePlayer('p2', 'Bob'), makePlayer('p3', 'Car')],
    votes: {},
    impostorIdx: 2,
    secretWord: 'Playa',
    hint: 'Lugar',
    rules: { turnTime: 30, roundsBeforeVote: 2, maxPlayers: 8, imposterHasHint: true, wordCategories: ['all'] },
  })

  it('records a vote', () => {
    const state = votingState()
    const next = applyCastVote(state, { voterId: 'p1', targetId: 'p3' })
    expect(next.votes['p1']).toBe('p3')
  })

  it('can change a vote', () => {
    let state = votingState()
    state = applyCastVote(state, { voterId: 'p1', targetId: 'p3' })
    state = applyCastVote(state, { voterId: 'p1', targetId: 'p2' })
    expect(state.votes['p1']).toBe('p2')
  })

  it('ignores invalid vote targets', () => {
    const state = votingState()
    const next = applyCastVote(state, { voterId: 'p1', targetId: 'missing' })
    expect(next.votes).toEqual({})
  })
})

describe('applyConfirmVote + computeResult', () => {
  const allVotedState = () => makeState({
    phase: 'voting',
    players: [makePlayer('p1', 'Ana'), makePlayer('p2', 'Bob'), makePlayer('p3', 'Car')],
    votes: { p1: 'p3', p2: 'p3', p3: 'p2' },
    impostorIdx: 2,
    secretWord: 'Playa',
    hint: 'Lugar',
    rules: { turnTime: 30, roundsBeforeVote: 2, maxPlayers: 8, imposterHasHint: true, wordCategories: ['all'] },
  })

  it('applyConfirmVote transitions to results when all players have confirmed', () => {
    let state = allVotedState()
    state = applyConfirmVote(state, 'p1')
    state = applyConfirmVote(state, 'p2')
    state = applyConfirmVote(state, 'p3')
    expect(state.phase).toBe('results')
    expect(state.result).not.toBeNull()
  })

  it('computeResult: impostor found when most-voted player is impostor', () => {
    const result = computeResult(allVotedState())
    expect(result.found).toBe(true)
    expect(result.impostorId).toBe('p3')
    expect(result.impostorName).toBe('Car')
    expect(result.tally).toEqual({ p2: 1, p3: 2 })
    expect(result.secretWord).toBe('Playa')
  })

  it('computeResult: impostor not found when most-voted is not impostor', () => {
    const state = makeState({
      phase: 'voting',
      players: [makePlayer('p1', 'Ana'), makePlayer('p2', 'Bob'), makePlayer('p3', 'Car')],
      votes: { p1: 'p2', p2: 'p2', p3: 'p1' },
      impostorIdx: 2,
      secretWord: 'Playa',
      hint: 'Lugar',
      rules: { turnTime: 30, roundsBeforeVote: 2, maxPlayers: 8, imposterHasHint: true, wordCategories: ['all'] },
    })
    const result = computeResult(state)
    expect(result.found).toBe(false)
    expect(result.impostorId).toBe('p3')
  })
})
