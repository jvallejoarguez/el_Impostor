import React from 'react'
import { Logo, useIsMobile } from './primitives.jsx'
import { wordCategoriesLabel } from '../wordCategories.js'
import { HOME_FAQ } from '../homeFaq.js'
import { AvatarPickerButton } from './avatar-picker.jsx'
import { readAvatarPreference, saveAvatarPreference } from '../avatarPreferences.js'
import { seasonalAvatarsOpen, seasonalAvatarsSoon } from '../../../shared/avatars.js'
import { track } from '../analytics.js'
import { FeedbackHint } from './feedback.jsx'
import { StreamerSwitch } from './screens-lobby.jsx'
import { useStreamerMode } from '../streamerMode.js'
import { christmasHomeOpen } from '../homeSeason.js'

// A separate chunk, fetched only in season. The game must work without it, so a failed load draws nothing.
const ChristmasHome = React.lazy(() => import('./christmas-home.jsx').catch(() => ({ default: () => null })))

// Mirrors the crawlable copy in index.html, which React replaces on render.
const HOME_CATEGORY_LINKS = [['animales', 'animales'], ['comida', 'comida'], ['lugares', 'lugares'], ['futbol', 'fútbol'], ['streamers', 'streamers'], ['creadores-latinoamericanos', 'creadores latinoamericanos']]

// Interest test: there is no app yet. The tap is counted and the answer says so.
function AppWaitlist() {
  const [joined, setJoined] = React.useState(false)
  const join = platform => { track('app_waitlist', { method: platform }); setJoined(true) }
  return <section className="card home-app" aria-labelledby="app-title">
    <h2 id="app-title">El Impostor, también como app</h2>
    {joined ? <p role="status"><strong>¡Apuntado!</strong> La app todavía no está lista: estamos midiendo cuánta gente la quiere antes de hacerla. Mientras tanto, se juega igual desde el navegador.</p> : <>
      <p>Apúntate a la lista de espera de la beta para Android y iPhone.</p>
      <div className="home-app-actions"><button className="btn btn--ghost" onClick={() => join('android')}>La quiero en Android</button><button className="btn btn--ghost" onClick={() => join('ios')}>La quiero en iPhone</button></div>
    </>}
  </section>
}

function HomeScreen({ mode, error, creating, category, initialName, onCreateRoom, onJoinRoom, onOnePhone, onSubmitName, onBack }) {
  const isMobile = useIsMobile()
  const [christmas] = React.useState(() => christmasHomeOpen())
  if (mode === 'create') return <CreateNameForm error={error} creating={creating} category={category} initialName={initialName} onSubmitName={onSubmitName} onBack={onBack}/>
  return <main className={`home-page screen-pad ${christmas ? 'home-page--xmas' : ''}`}>
    <header className="club-masthead"><a href="/" className="club-monogram" aria-label="El Impostor, inicio"><img src="/favicon.svg" alt="" width="52" height="52"/></a><a href="/como-jugar/">Reglas</a></header>
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-intro">
      <h1 id="home-title" className="home-brand"><span className="sr-only">El Impostor: juego del impostor online con amigos</span><span aria-hidden="true"><Logo size={isMobile ? 0.62 : 1}/></span></h1>
      <p className="home-tagline">El juego del impostor, con un solo móvil o en sala online. Todos reciben la misma palabra menos el impostor. Dad pistas por turnos y votad quién es.</p>
      <ul className="home-benefits"><li>3–16 jugadores</li><li>Gratis</li><li>Sin registro</li></ul>
      <div className="home-actions">
        <button className="btn btn--primary btn--lg" onClick={onCreateRoom}>＋ Crear sala</button>
        <button className="btn btn--ghost btn--lg" onClick={onJoinRoom}>Unirse con código →</button>
        <button className="btn btn--ghost btn--lg" onClick={onOnePhone}>Jugar con un solo móvil</button>
      </div>
      <p className="helper-text">En una sala cada uno juega con su móvil. Con un solo móvil, os lo vais pasando.</p>
      {(seasonalAvatarsOpen() || seasonalAvatarsSoon()) && <p className="home-season"><strong>Edición de Navidad</strong> {seasonalAvatarsOpen() ? 'Avatares de Navidad solo hasta el 1 de enero' : 'Avatares de Navidad del 1 de diciembre al 1 de enero'} y <a href="/juegos-para-navidad/">palabras de Navidad</a> ya disponibles.</p>}
      </div>
    </section>
    {christmas && <React.Suspense fallback={null}><ChristmasHome/></React.Suspense>}
    <section className="card club-how" aria-labelledby="how-title"><h2 id="how-title">Cómo se juega</h2><ol className="home-steps"><li><strong>Recibe tu palabra.</strong><span>Todos tienen la misma, menos el impostor.</span></li><li><strong>Da una pista.</strong><span>Una palabra por turno, sin decir la palabra secreta.</span></li><li><strong>Votad.</strong><span>Comentad las pistas y votad a quién creéis que es el impostor.</span></li></ol></section>
    <AppWaitlist/>
    <section className="home-about" aria-labelledby="about-title">
      <h2 id="about-title">Juego del impostor online, gratis y sin instalar</h2>
      <p>Juega al impostor online gratis, sin registro ni descargas. El Impostor es un juego de palabras y deducción social para jugar con amigos desde el navegador: crea una sala privada, comparte el enlace y descubre quién no conoce la palabra secreta antes de que consiga engañar al grupo. ¿Estáis juntos con un solo móvil? También podéis pasároslo para que cada uno vea su palabra en privado y jugar en voz alta.</p>
      <p>El anfitrión puede combinar 21 categorías y 420 palabras con pistas, como {HOME_CATEGORY_LINKS.map(([slug, label], i) => <React.Fragment key={slug}>{i ? (i === HOME_CATEGORY_LINKS.length - 1 ? ' y ' : ', ') : ''}<a href={`/palabras-para-el-impostor/${slug}/`}>{label}</a></React.Fragment>)}.</p>
    </section>
    <section className="home-faq" aria-labelledby="faq-title">
      <h2 id="faq-title">Preguntas frecuentes</h2>
      {HOME_FAQ.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <FeedbackHint/>
    <nav className="home-seo-links" aria-label="Guías de El Impostor"><a href="/como-jugar/">Cómo jugar</a><a href="/palabras-para-el-impostor/">Palabras y categorías</a><a href="/juego-impostor-online/">Jugar online con amigos</a><a href="/que-decir-si-eres-el-impostor/">Qué decir si eres el impostor</a><a href="/jugar-en-discord-y-twitch/">Discord y Twitch</a><a href="/juegos-para-navidad/">Juegos para Navidad</a></nav>
  </main>
}

function CreateNameForm({ error, creating, category = 'all', initialName = '', onSubmitName, onBack }) {
  const [name, setName] = React.useState(initialName)
  const [avatarId, setAvatarId] = React.useState(readAvatarPreference)
  const canSubmit = name.trim().length >= 2 && !creating
  return <main className="entry-page screen-pad">
    <button onClick={onBack} className="btn btn--ghost btn--sm entry-back">← Volver</button>
    <form className="card entry-card slide-up" onSubmit={e => {e.preventDefault(); if (canSubmit) onSubmitName(name.trim())}} aria-busy={creating}>
      <h1>Crear sala</h1>
      <p className="helper-text">Elige tu nombre y comparte el enlace. No necesitas una cuenta.</p>
      {category !== 'all' && <p className="category-notice">Categoría: <strong>{wordCategoriesLabel(category)}</strong>. Podrás cambiarla en la sala.</p>}
      <div className="entry-portrait"><AvatarPickerButton name={name || "Ana"} avatarId={avatarId} size={88} disabled={creating} onSelect={value => {setAvatarId(value); saveAvatarPreference(value)}}/><span>Toca el avatar para cambiarlo.</span></div>
      <label htmlFor="create-name">Tu nombre</label>
      <input id="create-name" value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={16} required autoComplete="nickname" placeholder="Ej. Ana" autoFocus disabled={creating}/>
      <StreamerSwitch/>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="btn btn--primary btn--block" disabled={!canSubmit}>{creating ? 'Creando tu sala…' : 'Crear sala →'}</button>
    </form>
  </main>
}

function cleanCode(value) { return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) }
function JoinScreen({ error, initialCode = '', initialName = '', onJoin, onBack, onCreateRoom }) {
  const [code, setCode] = React.useState(() => cleanCode(initialCode))
  const [name, setName] = React.useState(initialName)
  const [avatarId, setAvatarId] = React.useState(readAvatarPreference)
  const canJoin = code.length === 4 && name.trim().length >= 2
  const streamer = useStreamerMode()
  return <main className="entry-page screen-pad">
    <button onClick={onBack} className="btn btn--ghost btn--sm entry-back">← Volver</button>
    <form className="card entry-card slide-up" onSubmit={e => {e.preventDefault(); if (canJoin) onJoin(name.trim(), code)}}>
      <h1>Unirse a una sala</h1>
      {initialCode && <p className="helper-text">El código de tu invitación ya está preparado.</p>}
      <div className="entry-portrait"><AvatarPickerButton name={name || "Ana"} avatarId={avatarId} size={88} onSelect={value => {setAvatarId(value); saveAvatarPreference(value)}}/><span>Toca el avatar para cambiarlo.</span></div>
      <label htmlFor="join-name">Tu nombre</label>
      <input id="join-name" value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={16} required autoComplete="nickname" placeholder="Ej. Ana" autoFocus/>
      <label htmlFor="join-code">Código de sala</label>
      <input id="join-code" className="room-code-input" type={streamer ? 'password' : 'text'} value={code} onChange={e => setCode(cleanCode(e.target.value))} onPaste={e => {e.preventDefault(); setCode(cleanCode(e.clipboardData.getData('text')))}} maxLength={4} minLength={4} required autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD" aria-describedby="code-help"/>
      <p id="code-help" className="helper-text">Los 4 caracteres que te ha pasado quien creó la sala.</p>
      <StreamerSwitch/>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="btn btn--primary btn--block" disabled={!canJoin}>Entrar a la sala →</button>
      <p className="helper-text">¿No tienes código? <button type="button" className="text-button" onClick={onCreateRoom}>Crea una sala</button></p>
    </form>
  </main>
}
export { HomeScreen, JoinScreen }
