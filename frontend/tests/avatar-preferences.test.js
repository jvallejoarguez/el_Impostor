import { describe, expect, it } from 'vitest'
import { readAvatarPreference } from '../src/avatarPreferences.js'
import { AVATAR_NAMES, BASE_AVATARS, avatarIndex, isAvatarId, seasonalAvatarsOpen, seasonalAvatarsSoon } from '../../shared/avatars.js'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ClueHistory } from '../src/components/clue-history.jsx'

describe('avatar preferences', () => {
  it('uses the selected portrait in the clue history as well as the lobby', () => {
    const html = renderToStaticMarkup(React.createElement(ClueHistory, {avatarStyle:'club', room:{players:[{id:'ana', name:'Ana', avatarId:0}], wordHistory:[]}}))
    expect(html).toContain('data-avatar="zorro"')
    expect(html).not.toContain('data-avatar="paloma"')
  })
  it('restores a selected portrait including the first and last choices', () => {
    for (const id of [0, BASE_AVATARS - 1]) {
      expect(readAvatarPreference({getItem:() => JSON.stringify(id)})).toBe(id)
      expect(avatarIndex('Ana', id)).toBe(id)
    }
  })
  it('falls back to a stable portrait if stored preferences are missing or invalid', () => {
    for (const raw of [null, '{', 'true', '"1"', '-1', '99', '1.2', '{}']) {
      expect(readAvatarPreference({getItem:() => raw})).toBeNull()
    }
    expect(readAvatarPreference({getItem:() => {throw new Error('blocked')}})).toBeNull()
    expect(avatarIndex('José', null)).toBe(avatarIndex('Jose\u0301', undefined))
    expect(avatarIndex('Ana', -1)).toBe(avatarIndex('Ana', null))
  })
  it('offers the Navidad avatars only from 1 December to 1 January', () => {
    const at = iso => Date.parse(iso)
    const last = AVATAR_NAMES.length - 1
    // Read at UTC-6: the edition opens at midnight in Mexico City and lasts through 1 January there.
    expect(seasonalAvatarsOpen(at('2026-12-01T05:59:00Z'))).toBe(false)
    expect(seasonalAvatarsSoon(at('2026-12-01T05:59:00Z'))).toBe(true)
    expect(seasonalAvatarsSoon(at('2026-11-01T05:59:00Z'))).toBe(false)
    expect(seasonalAvatarsOpen(at('2026-12-01T06:00:00Z'))).toBe(true)
    expect(seasonalAvatarsOpen(at('2027-01-02T05:59:00Z'))).toBe(true)
    expect(seasonalAvatarsOpen(at('2027-01-02T06:00:00Z'))).toBe(false)
    expect(isAvatarId(last, at('2026-12-24T20:00:00Z'))).toBe(true)
    expect(avatarIndex('Ana', last, at('2026-12-24T20:00:00Z'))).toBe(last)
    // November preview: the picker decides who can choose them, but the IDs already draw and travel.
    expect(isAvatarId(last, at('2026-11-18T12:00:00Z'))).toBe(true)
    // Outside the edition a saved Navidad avatar falls back to the name's own, always one of the first twelve.
    expect(isAvatarId(last, at('2026-10-20T12:00:00Z'))).toBe(false)
    expect(avatarIndex('Ana', last, at('2027-02-01T12:00:00Z'))).toBe(avatarIndex('Ana', null))
    for (const name of ['Ana', 'Bruno', 'Clara', 'José', 'Ñandú']) expect(avatarIndex(name, null, at('2026-12-24T20:00:00Z'))).toBeLessThan(BASE_AVATARS)
  })
})
