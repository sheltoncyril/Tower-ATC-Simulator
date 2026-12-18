# Architecture

The game is split into a pure simulation (`src/sim`, no DOM) and a browser UI (`src/ui`). The
simulation is deterministic for a given seed, which is what makes the scenario tests possible.

```
src/
  sim/                  pure TypeScript, runs in Node for tests
    geom.ts             vectors, headings, unit constants
    rng.ts              seeded PRNG
    airport.ts          airport graph model, builder, taxi routing, runway geometry
    airports/index.ts   airport layouts (data built with AirportBuilder)
    fleet.ts            aircraft performance types and airlines
    levels.ts           level (shift) definitions: runways, traffic, weather, emergencies
    game.ts             the simulation: spawning, aircraft state machine, commands, safety, scoring
    phraseology.ts      text -> Command parser (typed input and speech transcripts)
    taxi.ts             ground instructions: hold short of a taxiway, follow / give way / behind, expedite,
                        head-on and converging conflicts between taxiing aircraft (FAA 3-7-2, ICAO 12.3.4.7)
    tutorial.ts         scripted tutorial steps
    wake.ts             wake turbulence tables (FAA CWT and ICAO) for departures and approach spacing
    weather.ts          live weather: wind drift, scripted changes, storm cells, METAR, ATIS, LVP
    roles.ts            controller positions (Tower / Ground) and who works each aircraft
  net/                  browser-only multiplayer
    codes.ts            invite/reply codes (compressed WebRTC session descriptions)
    peer.ts             PeerLink: WebRTC data channel set up by pasting two codes, STUN only
    protocol.ts         host <-> guest messages
  ui/
    app.ts              screens, strips, popup menus, radio log, input handling, frame loop
    renderer.ts         Canvas2DRenderer implementing GameRenderer
    audio.ts            sound effects and optional pilot text-to-speech
    voice.ts            SpeechInput interface + browser speech recognition
  bot/
    controller.ts       BotController: an automated controller that plays through the radio (docs/BOT.md)
tests/                  vitest: geometry, routing, flows, safety, procedures, weather, multiplayer, fuzzing, full-level bot runs
e2e/                    Playwright: every shift loads, typed clearance, help, two-player session
```

## Simulation

`Game.step(dt)` advances in fixed 0.1 s steps: spawn traffic, update every aircraft, run safety
checks, update the tutorial. Everything the player can do goes through
`Game.issue({ callsign, kind, runway? })`, and `Game.available(aircraft)` lists what is valid right
now. The UI never mutates aircraft directly.

Aircraft phases: `final → landing → holding(vacated) → taxi → parked` for arrivals and
`holding(stand) → taxi → holding(holdingPoint) → lineup → lined → takeoff → climb` for departures,
with `goaround` and `stopped` (rejected takeoff, disabled on runway) as side branches.

Ground movement follows routes on the airport graph. A route never runs along a runway; whenever
the next node is on a runway the aircraft is not already on, it stops at the hold line until it has
a crossing clearance for that runway.
Taxiing aircraft also stop short of a taxiway they were told to hold short of, keep 70 m behind
traffic on their route ahead (round corners too), give way at junctions to traffic on their right,
and stop and call when they meet traffic head-on on a two-way taxiway (`taxi.ts`).

Safety checks (`checkSafety`): any aircraft on the ground inside a runway strip while another
aircraft is taking off or landing on that runway is a runway incursion (game over); ground
collisions on runways, near mid-air collisions and fuel exhaustion also end the game. Airborne
separation loss, wake turbulence, go-arounds and delays cost points (`PENALTY`, `REWARD`).

## Weather

`WeatherSim` (owned by `Game` as `game.wx`) keeps a *current* state (drifting wind, cells nearby)
and a *reported* state (what the ATIS says). The reported state and the ATIS letter only change on
a significant change (ICAO Annex 3 SPECI criteria), which is also what drives the METAR in the UI.
Levels describe their weather with `weather` (start), `weatherChanges` (scripted blends) and
`cells` (storm cell generator). Game rules read the weather through `game.wx` (wet runway,
windshear chance, LVP spacing and the ILS sensitive area rule, cells on the departure path / final).

## Multiplayer

Host-authoritative. The host's browser runs `Game` and sends `game.snapshot(logFrom)` ten
times a second, stamped with its clock and encoded by `net/delta.ts` as only the fields that changed
since the last one sent, numbers rounded (a busy level: about 0.8 KB instead of 6.5 KB, some 30 MB
an hour), plus a full keyframe every 10 s as a safety net. It skips a snapshot while the channel still has 64 KB
queued (a slow relay), so lag never builds up. The guest builds the same level locally (for the
airport and renderer) and never steps it: `net/smooth.ts` holds snapshots in a small jitter buffer,
plays them back a little in the past (one send interval plus the recent spread of arrival delays),
applies each with `applySnapshot` when its moment comes, and slides aircraft between snapshots,
coasting for at most 250 ms if the buffer runs dry. A link that drops (`disconnected`) gets 15 s to recover by itself
(`PeerLink` reports `interrupted`, then `open` or `closed`). Once it is lost, the host can create a
new invite into the running shift: the welcome carries `resume`, and a fresh encoder and `sentLog = 0`
send the guest the whole state again. Guests send `Command`s; the host applies them with
`game.issue(cmd, role)`, which refuses commands outside the sender's position (`roles.ts`).
Signalling is two pasted codes (offer and answer with all ICE candidates), so no game server is
needed. `net/ice.ts` builds the ICE server list: public STUN, the player's own TURN relay if saved,
and short-lived Cloudflare TURN credentials fetched from the Worker in `relay/` (see
[RELAY.md](RELAY.md)). WebRTC picks a direct path when one works and the relay otherwise.
A Cloudflare Worker (or any WebSocket relay) could replace the pasting later without touching the
game code, because `PeerLink` is the only piece that knows about the transport.

## Extending

- **New airport:** add a builder function in `src/sim/airports/index.ts` (design in a local frame,
  rotate to the real heading), register it in `AIRPORTS`, and add a level that uses it. The test in
  `tests/airports.test.ts` checks every gate can reach the departure runway and every arrival exit
  can reach every gate; `tests/levels.test.ts` has the bot (`src/bot`, [BOT.md](BOT.md)) play the level end to end, and
  `npm run soak` plays many more shifts of it.
- **New level:** add a `LevelDef` to `LEVELS`. Emergencies are scheduled with `{ at, kind }`.
- **New command:** add it to `CommandKind`, `COMMAND_LABELS`, `COMMAND_KEYS`, `available()`,
  `issue()` and `phraseFor()`, and a pattern in `phraseology.ts`. Taxi commands with a parameter (taxiway,
  traffic) live in `taxi.ts`; the buttons use the defaults from `Game.suggestions()`.
- **New renderer** (e.g. a 3D tower view): implement `GameRenderer` from `src/ui/renderer.ts`.
- **Voice input:** implement `SpeechInput` from `src/ui/voice.ts` (e.g. a local Whisper server) and
  pass the transcript to `parseCommand`, which already handles spoken digits and telephony callsigns.
