import React, { useEffect, useState } from 'react'
import { ClubAvatar, CLUB_CHARACTERS } from './club-avatars.jsx'
import { avatarIndex, BASE_AVATARS, seasonalAvatarsOpen, seasonalAvatarsSoon } from '../../../shared/avatars.js'
import { Sheet } from './sheet.jsx'
import { measurementEnabled, setMeasurementEnabled } from '../analytics.js'

export function AvatarPickerButton({ name, avatarId, onSelect, size = 76, showCrown = false, disabled = false, label = 'Cambiar tu avatar' }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const selected = avatarIndex(name, avatarId)
  const seasonOpen = seasonalAvatarsOpen()
  // During the November preview, accepting measurement unlocks the edition early.
  const [measured, setMeasured] = useState(measurementEnabled)
  const [declined, setDeclined] = useState(false)
  useEffect(() => {
    const update = () => setMeasured(measurementEnabled())
    window.addEventListener('el-impostor:consent-change', update)
    return () => window.removeEventListener('el-impostor:consent-change', update)
  }, [])
  const unlocked = seasonOpen || measured
  const option = (character, index, locked = false) => <button type="button" key={character} className="avatar-option" disabled={locked} aria-pressed={index === selected} autoFocus={index === selected} onClick={() => {
    if (onSelect(index) === false) { setError('No se ha podido guardar. Comprueba la conexión y reinténtalo.'); return }
    setOpen(false)
  }}><ClubAvatar name={name} preview={index} size={72}/><span>{character}</span>{index === selected && <span className="avatar-check" aria-hidden="true">✓</span>}</button>
  return <>
    <button type="button" className="avatar-edit" disabled={disabled} onClick={() => {setError(''); setOpen(true)}} aria-label={`${label}: ${CLUB_CHARACTERS[selected]}`} aria-haspopup="dialog">
      <ClubAvatar name={name} character={selected} size={size} showCrown={showCrown}/><span className="avatar-edit-mark" aria-hidden="true">✎</span>
    </button>
    {open && <Sheet title="Elige tu avatar" onClose={() => setOpen(false)} className="avatar-sheet">
      <div className="avatar-options">{CLUB_CHARACTERS.slice(0, BASE_AVATARS).map((character, index) => option(character, index))}</div>
      {(seasonOpen || seasonalAvatarsSoon()) && <>
        <p className="avatar-season"><strong>Edición de Navidad</strong> {seasonOpen ? 'Solo hasta el 1 de enero.' : unlocked ? 'Desbloqueada antes de tiempo. Hasta el 1 de enero.' : 'Del 1 de diciembre al 1 de enero.'}</p>
        <div className="avatar-options">{CLUB_CHARACTERS.slice(BASE_AVATARS).map((character, i) => option(character, BASE_AVATARS + i, !unlocked))}</div>
        {!unlocked && <div className="avatar-unlock">
          <p><strong>¿No quieres esperar?</strong> Acepta las cookies de medición y úsalos desde hoy. Medimos visitas, clics y campañas, nunca nombres, pistas ni roles, y puedes retirarlo cuando quieras en «Configurar medición». Si prefieres no aceptar, los tendrás igualmente el 1 de diciembre.</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setMeasurementEnabled(true); setDeclined(!measurementEnabled()) }}>Aceptar y desbloquear</button>
          {declined && <p role="status">Tu navegador pide no ser medido, así que la medición sigue desactivada. Los tendrás el 1 de diciembre.</p>}
          <p><a href="/privacidad/" target="_blank" rel="noreferrer">Privacidad y cookies</a></p>
        </div>}
      </>}
      {error && <p role="alert">{error}</p>}
    </Sheet>}
  </>
}
