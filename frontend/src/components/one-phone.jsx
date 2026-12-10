import React, { useEffect, useState } from 'react'
import words from '../../../worker/src/words.json'
import { Avatar, Sticker } from './primitives.jsx'
import { Sheet } from './sheet.jsx'
import { AvatarPickerButton } from './avatar-picker.jsx'
import { CategoryPicker, CountdownScreen, CustomWordsSheet, RuleStepper } from './screens-lobby.jsx'
import { CircleLayout, TimerRing } from './screens-game.jsx'
import { play, setMusic } from '../audio/soundManager.js'
import { normalizeWordCategories, wordCategoriesLabel } from '../wordCategories.js'
import { dealRound, joinNames, maxImpostors, playerNames } from '../localGame.js'
import { cleanCustomWords } from '../../../worker/src/gameLogic.js'
import { track } from '../analytics.js'
import { useFitText } from '../fitText.js'
import { FeedbackHint } from './feedback.jsx'
import '../one-phone.css'

// components/one-phone.jsx — a group sitting together shares one phone: it
// deals roles locally, is handed round so each player sees their own role in
// private, then keeps time while the group gives clues and votes out loud.

const SETUP_KEY = 'el-impostor-one-phone'
const TIMER_OPTIONS = [[0, 'Sin límite'], [60, '1 min'], [120, '2 min'], [180, '3 min'], [300, '5 min']]
const COUNT_WORDS = ['', 'Uno', 'Dos', 'Tres']

function readSetup() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY))
    const count = Math.min(16, Math.max(3, Number.isInteger(saved?.count) ? saved.count : 4))
    return {
      count,
      impostors: Math.min(maxImpostors(count), Math.max(1, Number.isInteger(saved?.impostors) ? saved.impostors : 1)),
      names: Array.isArray(saved?.names) ? saved.names.slice(0, 16).map(name => String(name).slice(0, 16)) : [],
      avatars: Array.isArray(saved?.avatars) ? saved.avatars.slice(0, 16).map(id => Number.isInteger(id) ? id : null) : [],
      custom: cleanCustomWords(saved?.custom),
      customOnly: saved?.customOnly === true,
      categories: normalizeWordCategories(saved?.categories),
      hint: saved?.hint !== false,
      timer: TIMER_OPTIONS.some(([value]) => value === saved?.timer) ? saved.timer : 120,
    }
  } catch { return { count: 4, impostors: 1, names: [], avatars: [], custom: [], customOnly: false, categories: ['all'], hint: true, timer: 120 } }
}

export default function OnePhoneGame({ category = 'all', onExit }) {
  // A category link (/?modo=un-movil&category=navidad) preselects it over the saved setup.
  const [setup, setSetup] = useState(() => ({ ...readSetup(), ...(category !== 'all' && { categories: [category] }) }))
  const [game, setGame] = useState(null)
  const [stage, setStage] = useState({ name: 'setup' })

  useEffect(() => { setMusic(stage.name === 'play' ? 'game' : stage.name === 'result' ? null : 'home') }, [stage.name])
  // Same 3-2-1 as rooms once the last player has seen their word; the talking clock starts at ¡YA!
  useEffect(() => {
    if (stage.name !== 'countdown') return
    const id = setTimeout(() => {
      setGame(g => ({ ...g, timerEnd: Date.now() + setup.timer * 1000 }))
      setStage({ name: 'play' })
    }, stage.end - Date.now())
    return () => clearTimeout(id)
  }, [stage])

  const deal = (players, used, method) => {
    setGame({ players, avatars: setup.avatars.slice(0, players.length), used, ...dealRound(words, { playerCount: players.length, impostors: setup.impostors, categories: setup.categories, used, custom: setup.custom, customOnly: setup.customOnly }) })
    setStage({ name: 'pass', idx: 0 })
    track('one_phone_started', { playerCount: players.length, category: setup.categories.join('_'), method })
  }
  const start = () => {
    try { localStorage.setItem(SETUP_KEY, JSON.stringify(setup)) } catch {}
    deal(playerNames(setup.names, setup.count), [], 'setup')
  }
  const hide = () => {
    const next = stage.idx + 1
    if (stage.again) return setStage({ name: 'play' })
    if (next < game.players.length) return setStage({ name: 'pass', idx: next })
    setStage({ name: 'countdown', end: Date.now() + 4000 })
  }
  const reveal = () => {
    play('roleImpostor')
    track('one_phone_finished', { playerCount: game.players.length, category: setup.categories.join('_') })
    setStage({ name: 'result' })
  }

  if (stage.name === 'setup') return <SetupScreen setup={setup} onChange={patch => setSetup(s => ({ ...s, ...patch }))} onStart={start} onBack={onExit}/>
  if (stage.name === 'countdown') return <CountdownScreen timerEnd={stage.end}/>
  const name = game.players[stage.idx]
  if (stage.name === 'pass') return <PassScreen key={`${stage.idx}-${stage.again}`} name={name} avatarId={game.avatars[stage.idx]} step={stage.again ? null : stage.idx + 1} total={game.players.length}
    onReveal={() => { play('wordSubmit'); setStage({ ...stage, name: 'secret' }) }} onCancel={() => setStage(stage.again ? { name: 'play' } : { name: 'setup' })}/>
  if (stage.name === 'secret') return <SecretScreen isImpostor={game.impostorIdxs.includes(stage.idx)} impostors={game.impostorIdxs.length} word={game.word} hint={setup.hint ? game.hint : ''}
    last={stage.again || stage.idx === game.players.length - 1} onHide={hide}/>
  if (stage.name === 'play') return <PlayScreen game={game} duration={setup.timer} category={setup.customOnly && setup.custom.length ? 'Palabras propias' : wordCategoriesLabel(setup.categories)} onRestartTimer={() => setGame(g => ({ ...g, timerEnd: Date.now() + setup.timer * 1000 }))} onPeek={idx => setStage({ name: 'pass', idx, again: true })}
    onReveal={reveal} onExit={() => setStage({ name: 'setup' })}/>
  return <ResultScreen game={game} hint={setup.hint} onAgain={() => deal(game.players, [...game.used, game.word], 'repeat')} onSetup={() => setStage({ name: 'setup' })} onExit={onExit}/>
}

// Laid out like the room lobby: the group on one side, the rules on the other, one launch bar.
function SetupScreen({ setup, onChange, onStart, onBack }) {
  const [sheet, setSheet] = useState('')
  const setSeat = (key, i, value) => { const list = [...setup[key]]; list[i] = value; onChange({ [key]: list }) }
  const setCount = count => onChange({ count, impostors: Math.min(setup.impostors, maxImpostors(count)) })
  const maxCount = maxImpostors(setup.count)
  const names = playerNames(setup.names, setup.count)
  const customCount = setup.custom.length
  return <main>
    <form className="room-lobby one-phone-setup" onSubmit={e => { e.preventDefault(); onStart() }}>
      <header className="room-topbar">
        <button type="button" onClick={onBack} className="room-leave">← Volver</button>
        <h1>Jugar con un solo móvil</h1>
      </header>
      <div className="room-panels">
        <section className="room-group" aria-labelledby="players-title">
          <div className="room-section-heading"><h2 id="players-title">El grupo</h2><span>{setup.count} / 16</span></div>
          <p className="room-host-note">Os pasáis el móvil para que cada uno vea su palabra en secreto. Toca un avatar para cambiarlo.</p>
          <div className="room-roster">
            {names.map((name, i) => <div key={i} className="room-person">
              <AvatarPickerButton name={name} avatarId={setup.avatars[i]} label={`Cambiar el avatar de ${name}`} size={76} onSelect={id => setSeat('avatars', i, id)}/>
              <input className="one-phone-name-input" aria-label={`Nombre del jugador ${i + 1}`} placeholder={`Jugador ${i + 1}`} maxLength={16} autoComplete="off"
                value={setup.names[i] ?? ''} onChange={e => setSeat('names', i, e.target.value)}/>
            </div>)}
            {setup.count < 16 && <button type="button" className="room-empty-seat" onClick={() => setCount(setup.count + 1)} aria-label="Añadir un jugador"><span aria-hidden="true">＋</span><small>Añadir</small></button>}
          </div>
        </section>
        <section className="room-settings" aria-labelledby="settings-title">
          <div className="room-section-heading"><h2 id="settings-title">Personalizar partida</h2><span aria-hidden="true">⚙</span></div>
          <button type="button" className="room-category-button" onClick={() => setSheet('categories')} aria-haspopup="dialog"><span><small>Categorías</small><strong>{wordCategoriesLabel(setup.categories)}</strong></span><span aria-hidden="true">›</span></button>
          <button type="button" className="room-category-button room-custom-words" onClick={() => setSheet('custom')} aria-haspopup="dialog"><span><small>Palabras propias</small><strong>{customCount ? `${customCount} palabra${customCount === 1 ? '' : 's'} · ${setup.customOnly ? 'solo propias' : 'mezcladas con las categorías'}` : 'Añade las vuestras'}</strong></span><span aria-hidden="true">›</span></button>
          <div className="room-quick-rules">
            <RuleStepper label="Jugadores" value={setup.count} min={3} max={16} step={1} editable onChange={setCount}/>
            <RuleStepper label="Impostores" value={setup.impostors} min={1} max={maxCount} step={1} editable onChange={impostors => onChange({ impostors })}/>
          </div>
          {maxCount === 1 && <p className="one-phone-impostor-note">Con 5 jugadores o más podéis jugar con 2 impostores.</p>}
          <div className="room-extra-rules">
            <label className="room-capacity"><span>Tiempo para hablar</span><select value={setup.timer} onChange={e => onChange({ timer: Number(e.target.value) })}>{TIMER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <div className="room-hint"><span>Pista al impostor</span><button type="button" className="room-switch" role="switch" aria-checked={setup.hint} aria-label="Dar una pista al impostor" onClick={() => onChange({ hint: !setup.hint })}><span/></button></div>
          </div>
        </section>
      </div>
      <footer className="room-launch">
        <p role="status"><span className="room-ready-dot is-ready"/>{setup.count} jugadores · {setup.impostors > 1 ? `${COUNT_WORDS[setup.impostors].toLowerCase()} impostores` : 'un impostor'}</p>
        <button type="submit" className="btn btn--primary">Repartir palabras →</button>
      </footer>
      {sheet === 'categories' && <Sheet title="Categorías" onClose={() => setSheet('')} className="category-sheet"><CategoryPicker value={setup.categories} editable onChange={categories => onChange({ categories })}/><button type="button" className="btn btn--primary sheet-done" onClick={() => setSheet('')}>Listo</button></Sheet>}
      {sheet === 'custom' && <CustomWordsSheet count={customCount} only={setup.customOnly} initial={setup.custom.join('\n')} onClose={() => setSheet('')}
        onSave={(list, only) => { const custom = cleanCustomWords(list); onChange({ custom, customOnly: only && custom.length > 0 }) }}/>}
    </form>
  </main>
}

// Holds nothing secret: this is what the table sees while the phone changes hands.
function PassScreen({ name, avatarId, step, total, onReveal, onCancel }) {
  return <main className="reveal one-phone-stage">
    <div className="reveal-rays" aria-hidden="true"/>
    {step && <p className="one-phone-step">{step} de {total}</p>}
    <p className="reveal-kicker pop">Pasa el móvil a</p>
    <Avatar name={name} avatarId={avatarId} size={110}/>
    <h1 className="reveal-word slam one-phone-name">{name}</h1>
    <p className="one-phone-note">Que nadie más mire la pantalla.</p>
    <button className="btn btn--primary btn--lg one-phone-armed" onClick={onReveal}>Soy {name}: ver mi palabra</button>
    <button className="text-button one-phone-cancel" onClick={onCancel}>{step ? 'Volver a la configuración' : 'Cancelar'}</button>
  </main>
}

// Both roles share one look and one sound, so nobody learns anything from across the table.
function SecretScreen({ isImpostor, impostors, word, hint, last, onHide }) {
  const text = isImpostor ? 'IMPOSTOR' : word.toUpperCase()
  const fitRef = useFitText(text, 'min(22vw, 160px)')
  const others = impostors === 2 ? 'Hay otro impostor, pero no sabes quién es. ' : impostors > 2 ? `Hay otros ${COUNT_WORDS[impostors - 1].toLowerCase()} impostores, pero no sabes quiénes son. ` : ''
  return <main className="reveal one-phone-stage">
    <p className="reveal-kicker">{isImpostor ? (impostors > 1 ? 'Eres un' : 'Eres el') : 'Tu palabra es'}</p>
    <h1 ref={fitRef} className="reveal-word one-phone-secret">{text}</h1>
    <div className="reveal-hint">
      {isImpostor ? <>{hint ? <><span>Tu pista</span><strong>{hint}</strong></> : null}<span>{others}Escucha las pistas y finge que conoces la palabra.</span></>
        : <span>No la digas en voz alta. {COUNT_WORDS[impostors]} de vosotros no la {impostors > 1 ? 'saben' : 'sabe'}.</span>}
    </div>
    <button className="btn btn--primary btn--lg one-phone-armed" onClick={onHide}>{last ? 'Ocultar' : 'Ocultar y pasar el móvil'}</button>
  </main>
}

// The room's table, adapted: clues are spoken and argued out loud, so the phone just keeps the clock
// while everyone fidgets in their seat.
function PlayScreen({ game, duration, category, onRestartTimer, onPeek, onReveal, onExit }) {
  const { players, starterIdx } = game
  const solo = game.impostorIdxs.length === 1
  const [left, restart] = useTalkTime(duration > 0 ? game.timerEnd : null)
  const clock = left == null ? '∞' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  const mood = left === 0 ? 'is-over' : left != null && left <= 10 ? 'is-low' : ''
  return <main className={`gameplay-page one-phone-table ${mood}`}>
    <div className="game-topbar">
      <div className="game-chips"><Sticker color="ink" rotate={-2}>Empieza {players[starterIdx]}</Sticker><Sticker color="mustard" rotate={1}>{category}</Sticker></div>
      {duration > 0 && <button className="secret-toggle one-phone-restart" onClick={() => { onRestartTimer(); restart() }}>↻ Reiniciar tiempo</button>}
    </div>
    <div className={`gameplay-circle ${players.length > 6 ? 'is-large-group' : ''}`}>
      <CircleLayout players={players.map((name, i) => ({ id: i, name, avatarId: game.avatars[i] }))} activeIdx={-1} words={{}} blank=""
        timeFrac={left == null ? 1 : left / duration} timerRemaining={clock}/>
    </div>
    <div className="gameplay-bottom turn-row">
      <div>
        <h1 className="turn-title">{left === 0 ? '¡Tiempo! A votar' : '¡A discutir!'}</h1>
        <div className="turn-sub">{left === 0 ? (solo ? 'Señalad a quién creéis que es el impostor.' : `Señalad a los ${COUNT_WORDS[game.impostorIdxs.length].toLowerCase()} que creéis que son impostores.`)
          : left == null ? `Pistas en voz alta empezando por ${players[starterIdx]}, y a debatir quién miente.` : `La discusión dura ${duration / 60} min. Pistas en voz alta empezando por ${players[starterIdx]}.`}</div>
      </div>
      <button className="btn btn--primary" onClick={onReveal}>{solo ? 'Revelar impostor' : 'Revelar impostores'}</button>
    </div>
    <div className="results-actions">
      <details className="result-share"><summary>¿Alguien olvidó su palabra?</summary><div className="result-share-actions">
        {players.map((name, i) => <button key={i} className="btn btn--ghost btn--sm" onClick={() => onPeek(i)}>{name}</button>)}
      </div></details>
    </div>
    <footer className="game-exit"><button className="text-button" onClick={onExit}>Terminar partida</button></footer>
  </main>
}

// The deadline lives in the game, so checking a forgotten word doesn't reset it. null = no limit.
function useTalkTime(end) {
  const [now, setNow] = useState(Date.now)
  const left = end ? Math.max(0, Math.ceil((end - now) / 1000)) : null
  useEffect(() => {
    if (!left) return
    const id = setTimeout(() => setNow(Date.now()), 250)
    return () => clearTimeout(id)
  }, [now, left])
  useEffect(() => { if (left === 0) play('go'); else if (left && left <= 10) play('timerWarning') }, [left])
  return [left, () => setNow(Date.now())]
}

function ResultScreen({ game, hint, onAgain, onSetup, onExit }) {
  const impostors = game.impostorIdxs.map(idx => game.players[idx])
  const avatar = i => game.avatars[game.impostorIdxs[i]]
  const solo = impostors.length === 1
  return <main className="results-page">
    <h1 className="results-title slam is-impostor one-phone-title">¡{solo ? 'Era' : 'Eran'} {joinNames(impostors)}!</h1>
    <section className="card results-card slide-up">
      {solo ? <div className="imposter-row"><Avatar name={impostors[0]} avatarId={avatar(0)} size={96}/><div><div className="result-label">El impostor era</div><div className="imposter-name">{impostors[0]}</div></div></div>
        : <div className="one-phone-impostors"><div className="result-label">Los impostores eran</div>
          {impostors.map((name, i) => <div className="imposter-row" key={i}><Avatar name={name} avatarId={avatar(i)} size={64}/><div className="imposter-name">{name}</div></div>)}</div>}
      <div className="result-word"><div className="result-label">La palabra secreta era</div><div>{game.word}</div></div>
      {hint && game.hint && <p className="helper-text">{solo ? 'Pista del impostor' : 'Pista de los impostores'}: <strong>{game.hint}</strong></p>}
    </section>
    <div className="results-actions">
      <button className="btn btn--primary btn--lg btn--block" onClick={onAgain}>↻ Otra partida</button>
      <button className="btn btn--ghost btn--block" onClick={onSetup}>Cambiar jugadores o reglas</button>
      <button className="text-button" onClick={onExit}>Volver al inicio</button>
    </div>
    <FeedbackHint/>
  </main>
}
