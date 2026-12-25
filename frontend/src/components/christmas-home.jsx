import React from 'react'
import { createPortal } from 'react-dom'
import { StandingCharacter } from './club-avatars.jsx'
import '../christmas.css'

// Each flake is one tiny element with one transform animation, which the compositor runs by itself:
// no canvas, no timers, no per-frame work on the main thread. Phones show the first 34 (see christmas.css).
const fraction = n => n - Math.floor(n)
const FLAKES = Array.from({ length: 64 }, (_, i) => {
  const depth = fraction(i * 0.5698 + 0.31) // 0 far, 1 near: nearer flakes are bigger, brighter and faster
  const drawn = i % 5 === 2
  const fall = 19 - depth * 9
  return { drawn, style: {
    // Golden-ratio steps spread any number of flakes evenly across the width.
    '--x': `${(fraction(i * 0.618034 + 0.1) * 100).toFixed(1)}%`,
    '--rest': `${(fraction(i * 0.754878 + 0.2) * 100).toFixed(1)}%`,
    '--size': `${(drawn ? 15 + depth * 13 : 4 + depth * 7).toFixed(1)}px`,
    '--glow': (0.35 + depth * 0.4).toFixed(2),
    '--fall': `${fall.toFixed(1)}s`,
    '--drift': `${((i % 2 ? 1 : -1) * (10 + fraction(i * 0.37) * 14)).toFixed(1)}px`,
    '--delay': `${(-fraction(i * 0.754878 + 0.2) * fall).toFixed(1)}s`,
  } }
})

// Decoration only: nothing here takes space in the layout, receives taps or reaches screen readers.
export default function ChristmasHome() {
  return <>
    {createPortal(<div className="xmas-sky" aria-hidden="true">
      {FLAKES.map(({ drawn, style }, i) => <i key={i} className={drawn ? 'xmas-flake xmas-flake--drawn' : 'xmas-flake'} style={style}/>)}
    </div>, document.body)}
    <div className="xmas-lights" aria-hidden="true"/>
    <div className="xmas-cast" aria-hidden="true">
      <StandingCharacter character="árbol" className="xmas-tree"/>
      <StandingCharacter character="regalo" className="xmas-gift"/>
      <StandingCharacter character="muñeco" className="xmas-snowman" masked/>
    </div>
  </>
}
