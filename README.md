# Christmas Lights Bingo — v0.2 Card Manager

> **This is the v0.2 preview repository**, published at [https://jtpenoyer.github.io/christmas-lights-bingo-preview/](https://jtpenoyer.github.io/christmas-lights-bingo-preview/). It is **not the official live site**, which is [jtpenoyer/christmas-lights-bingo](https://github.com/jtpenoyer/christmas-lights-bingo) ([official site](https://jtpenoyer.github.io/christmas-lights-bingo/)).

Card Manager is a static web app for creating and playing shared bingo cards. Organizers choose a Card Pack, optionally add regional items, and share one signed link or QR code per team or vehicle. The built `index.html` and `leaderboard.html` include their own CSS, JavaScript, and QR generator; live sync uses Supabase.

- [Preview card generator](https://jtpenoyer.github.io/christmas-lights-bingo-preview/)
- [Preview leaderboard](https://jtpenoyer.github.io/christmas-lights-bingo-preview/leaderboard.html)
- [Preview standalone radio](https://jtpenoyer.github.io/christmas-lights-bingo-preview/radio.html)

## Swappable Card Packs

The registry in `packs/card-packs.js` keeps themes, card items, trivia, visual effects, and user-facing copy separate from the core Card Manager. The first complete pack, `packs/christmas-lights-bingo.js`, declares the manifest `experience_id: "christmas-lights-bingo"` and `version: "1.0.0"`, which pairs it 1:1 with the matching Bingo DJ Story Pack.

Its themes include Ugly Sweater, Rudolph, Griswold Vacation, Winter Wonderland, Candy Cane Lane, and Mean One, with pack-controlled snow and light effects. To add another experience, register a Card Pack with `registerCardPack()` and include its file in `build.js`.

## ZIP-tagged, searchable add-on Item Packs

Regional and time-specific items live in optional add-on Item Packs. The first is `packs/addons/co-noco-local-teams.js` (**Colorado / Northern Colorado Local Teams**), which contains local team items that were moved out of the base pack.

Before generating cards, organizers can search add-ons in the generator by 5-digit ZIP code, 3-digit ZIP prefix, metro tag, region, or keyword, then bundle selected packs into the card. Selected items are merged without duplicates, and each card still has at most three word/phrase squares. Legacy signed card links, including those containing items later moved to an add-on, continue to open and verify.

## `event_config` session boundary

Event and session settings pass through one `event_config` object, created by `createEventConfig()` and `resolveEventConfig()` in `packs/card-packs.js`. This separates event setup from card gameplay so future events can define their own sessions.

| Field | Purpose |
| --- | --- |
| `event_id` | Identifies the event; maps to the existing event name and `event_key`. |
| `pack_id` | Selects the Card Pack (default: `christmas-lights-bingo`). |
| `addon_ids` | Lists the add-on Item Packs bundled into the cards. |
| `max_cards` | Maximum number of cards allowed for an event (default: 120). |
| `stream_url` | HTTP(S) live radio stream URL. |
| `admin_token` / `admin_controls` | Designates the admin card and enables its controls, such as Skip to Finale. |

The organizer password is required only for event and card setup (registering cards and clearing events), never for card updates. It is checked by the database and kept only in memory in the generator. Player cards update using their own per-card write token.

## Gameplay and sync

1. Open the generator, choose the event, teams, goal, Card Pack, theme, add-ons, and items, then generate the cards.
2. Share each card by text or email, copy its link, or use its QR code. **Share all links** sends the whole batch.
3. Players tap a square to mark it and double-tap a marked square to unmark it. Completing the goal prompts the team to Lock In and answer a timed trivia question. A correct answer records the finish time, freezes the card, and opens a shareable certificate. A wrong answer or timeout removes the most recent mark and replaces that square with a new item.

- **Bidirectional sync:** Card marks and item changes sync per cell through Supabase, and are also saved locally. Offline updates queue and retry when the connection returns. Only one primary device can Lock In and answer trivia; players can hand that role over to another device.
- **Signed links:** Card links (`#c=<payload>&s=<hmac16>`) use HMAC-SHA256 to detect tampering. A modified card shows a **MODIFIED CARD** banner. Read-only verification links never include the card's write token.
- **Skip to Finale:** A single designated admin card controls the finale. It reads `event_control_status` and can trigger Skip to Finale once through `trigger_skip_to_finale`, after two confirmations. The button stays disabled until the game has started and three cards have locked in a bingo for that event and test/live mode (`bingo_count`, added by `migrations/v8_finale_bingo_gate.sql`). Skip to Finale only works during awards: a rejected or ignored DJ acknowledgement (`skip_finale_ack`) shows that message.
- **Link address and browser storage:** Card links always use the address of the page that created them (origin and app directory). The internal `?linkBase=` query parameter or `BOARD_CONFIG.linkBase` can override this for that page only; no link address is saved. localStorage and sessionStorage keys are prefixed with `xlb@<app directory>::`, so apps hosted on the same origin do not share saved data. On first load, existing unprefixed app data is copied into that namespace without changing the original keys.
- **Live leaderboard:** Available as the standalone `leaderboard.html` and embedded on the back of each card. Finished teams rank first by earliest Lock In, followed by teams with the fewest squares remaining. The board never shows another team's card items or trivia questions. Test-mode cards use a separate test board.

## Mobile UX and performance

- **3D flip card:** The front shows the bingo card. The Info button flips it in 3D to reveal the live leaderboard, radio, sync and device handover, admin controls, theme, and help. With `prefers-reduced-motion`, the flip becomes a crossfade.
- **Unified status pills:** Cards, leaderboards, and radio use the same green, amber, and red CSS status pills.
- **Live radio:** Listen inline from the card or open the standalone `radio.html`. The inline audio element sits outside the flipping card, so flipping or marking squares does not interrupt playback. Radio icons show 🔇 when off, offline, or in error; 🔈 when connecting or reconnecting; and 🔊 when playing.
- **Battery optimizations:**
  - Card and leaderboard polling stop completely while the page is hidden, then refresh immediately and resume when it becomes visible.
  - Active cards poll every 10 seconds by default; a player's own taps still sync immediately. `?syncMs=` overrides the interval for testing.
  - Snow is generated only for the active view, and CSS animations pause while the page is hidden.
  - Infinite animations use opacity changes instead of repainting shadows or filters.
  - After a flip finishes, the inactive face is hidden and is restored just before the next flip.

## Radio listening keys

Each time the generator creates or regenerates an event, it creates a random 32-character lowercase hex listening key (16 bytes) and registers only its SHA-256 hash with `register_stream_key`, using the organizer password. Live cards and test-mode cards receive separate keys. Keys travel with card links as `#...&sk=<key>`, outside the signed card payload, so existing signed links remain valid. The runtime reads the key through `event_config.stream_key`.

The inline player requests the stream with `?key=<key>` (or `&key=<key>` when the stream URL already has a query). The standalone `radio.html` accepts `?key=`, `#key=`, `?sk=`, and `#sk=`. Cards without a key never request the stream and show a gray **Radio Unavailable** state.

Keys expire six hours after the optional **Event lock time for radio** in the generator. If that field is blank, they expire six hours after the cards are generated. Expiry cannot be more than 14 days away.

After unlocking the card generator with the organizer password, the **Radio listening key** section shows the current key masked, with **Reveal**, **Copy stream URL**, and **Rotate stream key**. Give the launcher the copied URL, or paste an admin-card link as before. Admin cards still carry the key in their links, but the back of the admin card has no key controls.

Rotation asks for confirmation and creates new live and test keys in the browser. It replaces the registered hashes through the password-gated `register_stream_key`, preserving the original expiry. Every team-card and admin-card link is output again with only `sk` changed; card contents, IDs, and signatures stay the same. Re-share the new links with every team and update the radio launcher. If this browser cannot rebuild the saved card links, rotation is disabled.

**Detecting a rejected key:** the player calls `audio.play()` synchronously during the tap for iOS, and in parallel sends a CORS `HEAD` request to the same keyed stream URL. It repeats this check when playback fails or reconnects. HTTP 401 or 403 stops playback and shows **Radio Unavailable** without reconnecting. A 5xx response, a network failure, or a timeout keeps the existing reconnect behavior. If the browser cannot read the probe response (for example, a 403 without CORS headers) or the server does not support HEAD, the player asks `validate_stream_key` whether the key is invalid. RadioStreamBot sends CORS headers on every HEAD response: 200 `audio/mpeg` with an empty body for a valid key, and 403 for a bad, missing, or expired key.

The backend migration is `migrations/v6_stream_keys.sql`. Migration `migrations/v6b_stream_key_generator_rotate.sql` revokes client access to the previous admin-token `rotate_stream_key` function while retaining the function itself. `public.event_stream_keys` is private. The launcher can read `public.event_stream_key_status`, which exposes only event identifiers, key hashes, and expiry/revocation status.

## Backend

Live sync and leaderboards use Supabase. `board.sql` contains the backend schema, and `migrations/` contains the bidirectional sync and event control migrations. Public client configuration is in `board-config.js`; clearing it switches the app to a local demo mode. Only the public anon/publishable key belongs in the app. Never commit a `service_role` key or the organizer password.

## Build and test

From the repository root:

```sh
node build.js                 # rebuilds index.html and leaderboard.html
node tests/board.test.js      # sync, leaderboard, admin, and battery unit tests
node tests/packs.test.js      # Card Packs, add-on search, and event_config unit tests
node tests/stream-key.test.js # radio listening key unit tests

cd tests && npm i && npx playwright install chromium && cd ..
python3 -m http.server 8765   # in a separate terminal, from the repository root
node tests/e2e.js             # Playwright end-to-end tests
```

Edit the source files (`index.src.html`, `leaderboard.src.html`, `app.js`, `app.css`, `board.js`, `board.css`, `qr.js`, and `packs/`) rather than the generated HTML, then rebuild. `radio.html` is a standalone page maintained in the preview repository.

The local unit tests and the Playwright suite do not write to the live database; the Playwright suite uses demo mode and a local mock. Test mode uses dummy trivia questions. Changing the signing key override `BINGO_SIGN_KEY` invalidates existing signed links.
