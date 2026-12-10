// Stable IDs in this array are part of the room protocol. Append; do not reorder.
export const AVATAR_NAMES = ['zorro', 'conejo', 'búho', 'gato', 'oso', 'mapache', 'rana', 'perro', 'polilla', 'paloma', 'nutria', 'ratón',
  'reno', 'muñeco', 'pingüino', 'galleta', 'árbol', 'regalo', 'estrella', 'oso polar']
// The first twelve are always available and are the only ones a name can get by default.
// The rest are the Navidad edition: pickable from 1 December to 1 January.
export const BASE_AVATARS = 12
// Dates are read at UTC-6 (Mexico City) so the edition lasts through 1 January across Latin America.
const seasonDate = (now) => new Date(now - 6 * 3600000)
export function seasonalAvatarsOpen(now = Date.now()) {
  const date = seasonDate(now)
  return date.getUTCMonth() === 11 || (date.getUTCMonth() === 0 && date.getUTCDate() === 1)
}
// November: the edition is announced. The picker lets players who accept measurement use it early,
// so the IDs are already valid for everyone's screen and for the server.
export function seasonalAvatarsSoon(now = Date.now()) {
  return seasonDate(now).getUTCMonth() === 10
}
export function isAvatarId(value, now) {
  return Number.isInteger(value) && value >= 0 && value < (seasonalAvatarsOpen(now) || seasonalAvatarsSoon(now) ? AVATAR_NAMES.length : BASE_AVATARS)
}
export function portraitSeed(name = '') {
  let value = 2166136261
  for (const char of name.normalize('NFC').toLowerCase()) value = Math.imul(value ^ char.codePointAt(0), 16777619)
  return value >>> 0
}
export function avatarIndex(name, avatarId, now) {
  return isAvatarId(avatarId, now) ? avatarId : portraitSeed(name) % BASE_AVATARS
}
