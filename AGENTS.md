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
│   ├── ws/useGameSocket.js      WebSocket hook — connects, reconnects, exposes send()
│   └── audio/soundManager.js   Web Audio synth SFX — call play("win") etc.
├── worker/src/
│   ├── index.js                 HTTP routing: POST /rooms, GET /rooms/:code/ws
│   ├── GameRoom.js              Durable Object — one per room, holds state + WS sessions
│   ├── gameLogic.js             Pure functions: applyJoin, applySubmitWord, etc.
│   └── words.json               60 Spanish word+hint pairs
└── worker/tests/
    └── gameLogic.test.js        Unit tests for all gameLogic functions
```

## Architecture Rules

Growth instrumentation and private feedback live in `worker/src/Engagement.js`; setup, definitions and retention are in `docs/growth.md`. Its alarms are separate from game-room alarms. Never broadcast the private `engagement` room metadata or accept server milestone events from clients. Browser events and feedback must use the allowlisted fields in `shared/engagement.js`, not a spread of game state. The report requires the server-only `INSIGHTS_READ_TOKEN` secret.

Private statistics live at `/admin-panel/` (separate Vite entry). `worker/src/Admin.js` enforces owner sessions using server-only `ADMIN_PASSWORD` and the `AdminAuth` Durable Object; Pages Functions proxy only the fixed admin API paths. Never expose either secret in frontend code or URLs. No admin telemetry. Page views require consent and preserve `path` separately from `landing`. `game_interrupted` is recoverable and is not an inferred failed game; never subtract activity totals to label failures. See `docs/growth.md` and `docs/deployment.md`.

1. **Privacy:** `impostorIdx`, `secretWord`, `hint` are NEVER sent in public `STATE` broadcasts.
   They travel only in private `ROLE` WebSocket messages to individual players.
2. **Server-authoritative:** All game state transitions happen in `GameRoom.js` by calling
   `gameLogic.js` functions. The frontend never mutates game state directly.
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
| JOIN           | `{ name, code, playerId, avatarId?, canWait? }` | First message on connect; again after LOBBY_OPEN; optional avatar ID 0–11 |
| MEASUREMENT_PREFERENCE | `{ enabled: false }` | Withdraw creator campaign attribution for future room events |
| READY          | `{}`                             | Lobby only                   |
| UPDATE_RULES   | `{ rules: Partial<Rules> }`      | Owner only, lobby only       |
| UPDATE_AVATAR  | `{ avatarId: number }`           | Own avatar only, lobby only; validated ID 0–11 |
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

## Consent and measurement

- `frontend/public/consent.js` is the shared consent gate for React and static SEO guides. Load it before `visit.js` together with `consent.css` on new entry pages.
- Optional acquisition, event deduplication and persisted feedback-prompt keys must never be read or written before acceptance. Missing, invalid or expired consent fails closed; necessary game storage remains available.
- JOIN may include `consent`, `attribution`, and `wasInvited` only after acceptance. Read the current preference on reconnect, never cache marketing metadata with connection credentials.
- Keep room `engagement` metadata out of public STATE. No-consent counters use `source=unattributed`. `/events` requires a valid versioned receipt; voluntary `/feedback` does not depend on analytics consent.
- Engagement keeps opinions, e-mails, event ids and consent receipts for at most 30 days. When a day expires, its alarm moves only the aggregated counters to the `history` object, which has no expiry. Never archive anything else there; the public policy promises it.
- That retention applies to Engagement only. GameRoom has no inactive-room deletion yet; do not promise otherwise.
- Public policy: `frontend/public/privacidad/index.html`. Public contact: mail@jvallejo.dev (Cloudflare Email Routing on the jvallejo.dev zone, forwards to the account Gmail). Never publish the Gmail address. The public author name is the alias `jvallejo.dev`; the legal name Javier Vallejo appears only once, in the policy's controller section (GDPR identity requirement). Use the alias in all other copy.
- Fonts are self-hosted under `frontend/public/fonts/`, with OFL licenses. Do not reintroduce automatic third-party font requests.
