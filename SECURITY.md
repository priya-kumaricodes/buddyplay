# Security Notes — Play with Friend

Last reviewed: 25 December 2026. This page explains, in simple words, what is
protected, what is **not** protected, and what could not be tested. This game is
**not "100% secure"** — no game that runs in a browser can honestly claim that.

## What was found in the audit (old build)

The old version was a single `index.html`. Main weaknesses:

1. The room code was only 6 characters made with `Math.random` — too easy to guess.
2. The optional PIN was only 4–6 digits and was sent in plain text when joining.
   If the host set no PIN, the guessable room code alone was enough to find the room.
3. The invite link put the room code in the web address (`?room=...`), so it could
   end up in server logs and browser history shared with other sites.
4. The secret seeds for *all* dice rolls were exchanged before the game started,
   so a modified (cheating) copy of the game could work out every future roll.
5. Messages were only protected by WebRTC. An attacker who controls the signalling
   server could try to swap who you are really talking to.
6. The host approved guests based only on a name typed by the guest — anyone could
   type your friend's name.
7. Some incoming messages were trusted too much (for example undo snapshots were
   barely checked, and there were no size or rate limits).
8. Names, chat and challenges were drawn with `innerHTML` (escaped, but fragile).
9. The PeerJS library was loaded at runtime from public CDNs, with no fixed version
   enforced by the site.
10. There was no Content-Security-Policy, HSTS, or frame protection. Everything was
    in one file, so a strict policy was impossible.

## What is protected now

- **Private invite link.** Creating a room makes a link like
  `/#r=<random room id>&k=<random 256-bit secret>`, made with
  `crypto.getRandomValues`. The part after `#` never goes to any server — including
  the PeerJS signalling server, which only ever sees a SHA-256 hash of the secrets
  (used as the peer address). A short code or PIN no longer joins anything; the
  old `?room=` links are refused. Maximum 2 players: after approval the room is
  locked and every other connection is closed immediately.
- **Approval needs proof.** Before the host approves, the guest receives nothing —
  no host name, no game state, no chat, no challenges. The guest's name is sent
  *encrypted*, after the secure handshake. Failed join attempts (bad signatures,
  bad handshakes, forged messages) are counted; after 5 the room locks itself.
- **End-to-end encryption.** The two phones do a hybrid key exchange
  (ML-KEM-768 + X25519) and sign it with ML-DSA-65 identities. Session keys come
  from HKDF over both shared secrets, the link secret, and the handshake
  transcript. Every message after that is AES-256-GCM encrypted with a separate
  key per direction and a counter nonce that is never reused. Tampered or replayed
  messages fail verification and the connection closes. The encryption **never**
  falls back to plain text. A fresh handshake happens for every new room/session.
- **Safety emojis.** Both phones show the same 4 emojis derived from the handshake.
  The host must tick "we compared the emojis" before the Approve button enables.
  (Read them out loud or compare in person — that human check is what stops the
  signalling server swapping in a stranger.)
- **Fair dice, every roll.** Each roll is a fresh commit–reveal: the roller first
  sends a hash commitment, the other phone sends a random value, then the roller
  reveals. The result is computed from both values with rejection sampling, so
  neither side can know or rig the result in advance. If somebody refuses to
  reveal, the other phone notices (timeout) and closes the connection. Undo
  restores the same roll for the same turn — the revealed values are kept, so the
  same turn always produces the same dice result.
- **Never trust the other player.** Every incoming message is checked for type,
  fields, sizes, sender, turn and game phase. Each phone re-checks every move
  itself and ignores illegal ones. The guest cannot trigger host actions (approve,
  pause, kick, force-pass, admin resolve). Message size and rate are limited.
- **No script injection.** Names, chat, Truths and Dares are rendered with
  `textContent` only. Text like `<script>...` typed by a player shows as plain text.
- **Website hardening.** All libraries are bundled into this site at pinned
  versions (`vendor.js`, built from `package.json`) — no runtime CDN scripts.
  `vercel.json` sends a strict Content-Security-Policy (scripts only from this
  site, no inline scripts), `frame-ancestors 'none'`, HSTS, `nosniff`,
  `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`.
  There is no analytics and no logging of messages or secrets. The "Delete my
  data" button on the home screen erases everything stored in the browser.

## What is NOT protected

- **Screenshots and photos.** If either player screenshots the game or chat, that
  copy is outside the game's control.
- **A compromised phone or browser.** Malware, a malicious browser extension, or
  someone who already controls a player's unlocked phone can read everything,
  including the invite link and chat. Encryption cannot fix a broken device.
- **A compromised Vercel account.** This is a static site: whoever controls the
  deployment could serve a modified copy of the game. The safety emojis would
  still match (both phones would run the same modified code), so always use the
  link from your trusted host. A future improvement would be signed releases.
- **Network observers.** The PeerJS signalling server and internet providers can
  still see IP addresses, connection times, and message sizes/timing. The other
  player also learns your IP address through the direct WebRTC connection.
  Message *contents* are encrypted; the fact that you are playing, and roughly
  how much you chat, is not hidden.
- **The other player themselves.** A determined opponent can stall (refuse to
  reveal a dice value, or not press buttons). The game detects and closes the
  connection, but in a two-player game with no referee there is no way to force
  a stalled roll to finish. They can also simply leave.
- **Local/Bot and Pass & Play games** run on one device and are not protected
  against that device's user — they are for practice only.
- **Old invite links.** A link stays valid until the room is closed or locked.
  Anyone you shared it with can keep trying to join that room (subject to host
  approval and the 5-attempt lock). Create a new room to cut off old links.

## What could not be tested here

- Real networks between two different cities/carriers (NAT behaviour, mobile
  data, hotel Wi-Fi). Tests were done with two browsers on one machine; the
  WebRTC/STUN path should behave the same, but very strict networks may still
  block peer-to-peer connections.
- Every browser/version combination (tests used Chromium-based Playwright).
  Very old browsers without `crypto.subtle` cannot play online.
- Production response headers were verified after deployment (CSP/HSTS present,
  HTTP 200) and the deployed site was smoke-tested in a browser.

## Tests that were run (December 2026)

- Third browser with the full invite link: locked out, sees nothing.
- Wrong or missing secret: cannot even reach the host; a forged handshake counts
  toward the 5-attempt room lock.
- Tampered ciphertext and replayed messages: rejected, connection closed.
- `<script>` / `<img onerror>` typed as name, chat and dare: shown as plain text,
  nothing executes.
- Fake moves, fake dice commitments/reveals, and guest-sent host actions
  (pause etc.): rejected or ignored.
- Full Ludo game and full Snakes & Ladders game completed between two browsers
  using the real per-roll commit–reveal (positions were set near the finish so
  the game could complete in reasonable time; every roll and move was played
  honestly through the normal protocol).
- Bot games, mobile layout (phone width), and "Delete my data" verified.
