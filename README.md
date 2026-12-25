# BuddyPlay

A private, no-download, 2-player online Ludo game built for two friends in
different cities. It runs entirely in the browser and can be hosted free on
Vercel as a static website.

**Live Demo:** <https://buddyplay-three.vercel.app/>

## Features

- **Private rooms with host approval** — the host creates a room and shares
  a private invite link containing a 256-bit secret (`#r=...&k=...`). There
  is no short room code or PIN any more. Before approval the guest receives
  nothing (no name, state, chat or challenges). Both phones display the same
  4 safety emojis; the host compares them out loud and ticks a confirmation
  box before **Approve** enables. The room locks to 2 players after approval
  and locks itself after 5 failed join attempts. See `SECURITY.md`.
- **Truth or Dare on capture** — when your token is cut and sent back to
  base, *you* face a random Truth question or Dare task. You mark it done,
  your opponent confirms (or sends you back to do it again).
- **Truth/Dare on HOME** — every time a token reaches HOME, the *other*
  player gets a challenge. The final token triggers a Grand Truth or Dare
  for the loser.
- **Custom challenge library** — add Truth questions and Dare tasks before
  and during the game. The host's list syncs to the guest after approval.
- **Colour choice** — every player picks their own colour (Red, Yellow,
  Green or Blue). Online, the guest's picker only unlocks after host
  approval, taken colours are blocked, and choices sync both ways.
- **Auto-move** — if only one token can move, it moves automatically. You
  only choose a token when you genuinely have a choice (e.g. rolling a 6
  with tokens still in base).
- **Undo (both agree)** — undo the last roll only after the other player
  accepts; tokens, captures and score restore on both phones.
- **3D dice** with a colour picker (Classic, Red, Blue, Gold, Purple, Neon).
- **Background music** generated in-browser with a separate Music on/off
  toggle (sound effects have their own toggle).
- **Chat pop notifications** — new messages pop in with a sound, badge,
  toast and flashing tab title so your friend notices them.
- **Live chat** while playing (device-to-device only).
- **Two separate games** — Classic Ludo (pure, no snakes/ladders) and a
  separate classic **Snakes & Ladders** 1–100 board. Pick one on the lobby
  before starting; online, the host's choice applies to both players.
- **Fair dice** — a fresh commit–reveal for *every* roll: the roller commits
  a hash, the other phone sends a random value, then the roller reveals.
  Neither side can know or rig a roll in advance; unfinished/tampered rolls
  close the connection. Undo replays the identical roll for the same turn.
- **End-to-end encrypted transport** — ML-KEM-768 + X25519 hybrid handshake
  with ML-DSA-65 identity signatures; AES-256-GCM for every message (fresh
  handshake per session, replay/tamper rejected, never plain-text fallback).
  Nothing is stored on a server; there is no account and no database.
- **Bot mode and Pass & Play mode** for instant/offline play.
- Admin controls: pause/resume, force-pass a stuck turn, resolve a stuck
  dare, kick and close the room. Rematches alternate who moves first.

## Rules used

- Roll a 6 to bring a token out of base.
- Extra turn on a 6, on a capture, and on reaching HOME.
- Three consecutive 6s cancel the turn.
- Star squares and start squares are safe (no capture). Two tokens of the
  same player on a non-safe square form a block that cannot be landed on.
- Exact roll required to finish a token into HOME (progress 56).
- In Snakes & Ladders: 1 token each, exact roll needed to reach 100,
  landing on a snake head slides you down (you get the Truth/Dare), and
  climbing a ladder gives the opponent a Truth/Dare.
- First to bring all 4 tokens home wins.

## Run locally

Any static server works, for example:

```bash
cd buddyplay
python3 -m http.server 8000
# open http://localhost:8000
```

Online play needs internet for the PeerJS signalling connection (the library
itself is bundled in `vendor.js` — no CDN at runtime) and both players must
keep the tab open. For a realistic two-phone test, deploy it (see below) and
open the link on both phones.

## Deploy on Vercel (free)

Option A — drag and drop (no CLI):

1. Zip the contents of this `buddyplay` folder
   (`index.html`, `app.js`, `styles.css`, `vendor.js`, `vercel.json`,
   `README.md`, `SECURITY.md`). Do not include `node_modules`.
2. Go to <https://vercel.com/new> and drag the zip onto the page
   (or create a new project and upload the files).
3. Deploy. No build command, no environment variables needed.
4. Copy your `*.vercel.app` URL and share it with your friend.

Option B — Vercel CLI:

```bash
cd buddyplay
npx vercel          # preview deploy
npx vercel --prod   # production deploy
```

## How a game starts

1. **Host** enters their name, picks the game and colour, and taps
   *Create Private Room*.
2. Host shares the private invite link in a private chat (it contains the
   secret key after `#` — share it with nobody else).
3. **Guest** opens the link, enters their name, and taps *Request to Join
   Room*. A secure encrypted handshake runs; both phones show the same 4
   safety emojis.
4. Host reads the emojis with the guest, ticks "we compared the safety
   emojis", and taps **Approve** (only if they match and it is really their
   friend). The room is now locked to these 2 players.
5. The guest picks a colour different from the host's, the host edits any
   Truths/Dares, then taps **Start Game**. Every roll from then on uses the
   per-roll commit–reveal fair dice.

## Privacy — honest notes

- The website code hosted on Vercel is public by design (any static site
  is), but it contains **no game data**. A third person who opens your link
  cannot enter a locked room, spectate, or read chat/dares.
- The room exists only while the host's tab is open. When the host leaves,
  the room is gone.
- Chat, moves and dares are end-to-end encrypted between the two phones and
  are never written to a server or database by this app. The PeerJS
  signalling server sees only a hash of the invite secrets plus IP/timing
  metadata. See `SECURITY.md` for the full honest list of what is and is
  not protected.
- As with any friend-to-friend game, the safety of your invite link depends
  on how privately you send it — keep it off public posts.
- The home screen has a **Delete my data** button that erases everything
  this site stored in your browser.

## Customisation

- No ready-made Truths/Dares are built in — the library starts empty.
  Add your own entries (Truth/Dare tabs, add/remove/clear) before or during
  the game. If it is empty when a challenge triggers, the challenger writes
  that Truth/Dare on the spot in the pop-up.
- Snakes & Ladders (separate game): edit `SNAKE_SNAKES` / `SNAKE_LADDERS`
  maps in `app.js` (cell numbers 1–100; defaults match a classic reference
  board photo).
- Colours/names: edit the `COLORS` config in `app.js`.
- Bundled libraries (`vendor.js` is built from pinned versions in
  `package.json` — PeerJS, @noble/curves, @noble/post-quantum). To rebuild
  after changing dependencies: `npm install && npm run build:vendor`.

## Troubleshooting

- **"Room not found"** — the host tab closed or the invite link is old/wrong.
  Ask the host to create a fresh room and send a new link.
- **Handshake failed / wrong emojis** — you did not use the exact same invite
  link. Re-open the host's latest link on both phones and compare again.
- **Stuck waiting** — both players must keep the tab visible/open. If one
  phone sleeps, the connection may drop; just create a new room.
- **Online library failed to load** — check the internet connection (the
  library is bundled with the site; signalling still needs internet). Bot
  and Pass & Play modes work fully offline.
