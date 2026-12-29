# El Impostor

Spanish-language social deduction word game (Among Us-style) for 3-16 players.
Real-time multiplayer over WebSockets. Anonymous play — no accounts.

## Stack
- **Frontend:** Vite 5 + React 18 (in `frontend/`)
- **Backend:** Cloudflare Workers + Durable Objects (in `worker/`)
- **Hosting:** Cloudflare Pages (frontend) + Cloudflare Workers (backend)

## Production (live)

| Surface  | URL                                                                |
|----------|--------------------------------------------------------------------|
| Frontend | https://juegoimpostor.app                                          |
| Worker   | https://el-impostor-worker-production.jvallejoarguez.workers.dev   |

Cloudflare account: `jvallejoarguez@gmail.com` (free tier). Pages project name: `el-impostor`; the fallback Pages URL is `https://el-impostor-djf.pages.dev` because `el-impostor.pages.dev` was already taken. Worker name: `el-impostor-worker-production` (the `-production` suffix comes from deploying with `--env production`).

Public author name: the alias **jvallejo.dev**. Use it in all user-facing copy; the legal name appears only once, in the controller section of `/privacidad/` (GDPR requires the controller's identity). Public contact email: `mail@jvallejo.dev` (Cloudflare Email Routing forwards it to the account Gmail); never publish the Gmail address.

See [`docs/deployment.md`](docs/deployment.md) for the full deployment story, gotchas hit, and the exact redeploy commands.

## Local Development

Prerequisites: Node 20+, Wrangler CLI (`npm i -g wrangler`), Cloudflare account.

```bash
npm install          # installs all workspaces
npm run dev          # starts wrangler dev (port 8787) + vite dev (port 3000) concurrently
```

Open http://localhost:3000 in 3 browser tabs to simulate 3 players.

## Deployment

```bash
# 1. Worker (must run first — Pages build needs the worker URL)
npm run deploy:worker

# 2. Build frontend with the worker URL baked in and deploy Pages.
#    Pin to main, otherwise it deploys to a branch preview.
npm run deploy:frontend
```

`FRONTEND_ORIGINS` lives in `worker/wrangler.toml` under `[env.production.vars]`. If the public frontend domains ever change, update it there and rerun step 1.

Full walkthrough and troubleshooting: [`docs/deployment.md`](docs/deployment.md).

## Project Structure

```
el-impostor/
├── frontend/src/
│   ├── app.jsx                  Main app, screen routing, WS state
│   ├── components/              Screen components (entry, lobby, game, vote, primitives)
│   │   ├── one-phone.jsx        One-phone mode: deals locally (localGame.js), pass-the-phone reveal, no Worker
│   │   └── christmas-home.jsx   Home decorations, 25 Dec–2 Jan (homeSeason.js); lazy chunk with christmas.css
│   ├── ws/useGameSocket.js      WebSocket hook — connects, reconnects, exposes send()
│   └── audio/soundManager.js   Web Audio synth SFX — call play("win") etc.
├── worker/src/
│   ├── index.js                 HTTP routing: POST /rooms, GET /rooms/:code/ws
│   ├── GameRoom.js              Durable Object — one per room, holds state + WS sessions
│   ├── gameLogic.js             Pure functions: applyJoin, applySubmitWord, etc.
│   └── words.json               420 Spanish words in 21 categories
└── worker/tests/
    └── gameLogic.test.js        Unit tests for all gameLogic functions
```

## Architecture Rules

1. **Privacy:** `impostorIdx`, `secretWord`, `hint`, `usedWords` (it includes the current word) are NEVER sent in public `STATE` broadcasts.
   They travel only in private `ROLE` WebSocket messages to individual players.
2. **Server-authoritative:** All game state transitions happen in `GameRoom.js` by calling
   `gameLogic.js` functions. The frontend never mutates game state directly. (One-phone mode is the
   exception by design: everyone shares the device, so it deals and reveals on the client.)
3. **Timers:** Turn timers and voting timers are Durable Object alarms (`ctx.storage.setAlarm`).
   Clients receive a `timerEnd` timestamp and render a local countdown. The server auto-advances
   on alarm fire regardless of whether the client acted. Every in-game phase has a deadline
   (including the 30 s between-round choice). Lobby and results have no game timer, so their alarm
   does housekeeping: it hands the host role over 20 s after the host drops and deletes rooms
   left without connected players for 30 minutes.
4. **Reconnection:** Players reconnect with the same `playerId` (stored per tab in `sessionStorage`;
   production also remembers the last room's ID in `localStorage` so reopening the invite in a new tab
   rejoins). The server marks them `connected: true` and re-sends their `ROLE` message. The 20 s
   keepalive is the plain string `ping`, answered by the runtime with `pong` without waking the room.
5. **Arriving mid-game:** A new player whose JOIN has `canWait: true` gets `WAITING` instead of an
   error and keeps the socket open, marked only `{ waiting: true }`: no player entry, no seat, no
   `STATE` or `ROLE`. When the room returns to the lobby the server sends `LOBBY_OPEN` and the client
   sends JOIN again on the same socket, so a full or deleted room answers with the usual `ERROR`.
   Results that everyone has left reopen after 20 s if someone is waiting. Without `canWait` (older
   cached clients) the server still rejects with `game_in_progress`.

## WebSocket Message Protocol

Client → Server: `{ type, payload }`

| Type           | Payload                          | Notes                        |
|----------------|----------------------------------|------------------------------|
| JOIN           | `{ name, code, playerId, canWait? }` | First message on connect; again after LOBBY_OPEN |
| READY          | `{}`                             | Lobby only                   |
| UPDATE_RULES   | `{ rules: Partial<Rules> }`      | Owner only, lobby only       |
| START_GAME     | `{}`                             | Owner only, 3+ players ready |
| SUBMIT_WORD    | `{ word: string }`               | Active player's turn         |
| BETWEEN_VOTE   | `{ choice: "continue"\|"vote" }` | Between-round phase          |
| CAST_VOTE      | `{ targetId: string }`           | Voting phase                 |
| CONFIRM_VOTE   | `{}`                             | Lock in vote                 |
| PLAY_AGAIN     | `{}`                             | Results — any player         |
| BACK_TO_LOBBY  | `{}`                             | Results — owner only         |
| LEAVE          | `{}`                             | Explicit exit: frees the lobby seat, passes host at once |

Server → Client:

| Type      | Broadcast? | Payload                                   |
|-----------|------------|-------------------------------------------|
| STATE     | All        | Full public game state (no secrets)       |
| ROLE      | Private    | `{ isImpostor, word, hint }`              |
| ERROR     | Private    | `{ message: string }`                     |
| WAITING   | Private    | `{}` — newcomer held outside the game     |
| LOBBY_OPEN | Waiting only | `{}` — back in the lobby: send JOIN again |

## Sounds

Call `play(name)` from `soundManager.js`. Effects are synthesised with Web Audio (no audio files); the context unlocks on the first tap or key press. The fixed sound button (`components/sound-toggle.jsx`) mutes everything and remembers it in `localStorage` (`el-impostor-sound`).

| Name          | Trigger                        |
|---------------|--------------------------------|
| tick          | Countdown each number          |
| go            | Countdown reaches ¡YA!         |
| join          | A player joins the lobby       |
| roleImpostor  | Role reveal: you're impostor   |
| roleCrewmate  | Role reveal: you have word     |
| yourTurn      | It becomes your turn           |
| timerWarning  | Each second of a turn's last quarter |
| wordSubmit    | Any player submits a word      |
| voteCast      | You cast a vote                |
| win           | Impostor found (team wins)     |
| lose          | Impostor escapes               |
