# Architecture

The game is split into a pure simulation (`src/sim`, no DOM) and a browser UI (`src/ui`). The
simulation is deterministic for a given seed, which is what makes the scenario tests possible.

```
src/
  sim/                  pure TypeScript, runs in Node for tests
    geom.ts             vectors, headings, unit constants
    rng.ts              seeded PRNG
    airport.ts          airport graph model, builder, taxi routing, runway geometry
    airports/index.ts   KSAN, KLGA, KLAX layouts (data built with AirportBuilder)
    fleet.ts            aircraft performance types and airlines
    levels.ts           level (shift) definitions: runways, traffic, weather, emergencies
    game.ts             the simulation: spawning, aircraft state machine, commands, safety, scoring
    phraseology.ts      text -> Command parser (typed input and speech transcripts)
    tutorial.ts         scripted tutorial steps
  ui/
    app.ts              screens, strips, popup menus, radio log, input handling, frame loop
    renderer.ts         Canvas2DRenderer implementing GameRenderer
    audio.ts            sound effects and optional pilot text-to-speech
    voice.ts            SpeechInput interface + browser speech recognition
tests/                  vitest: geometry, routing, flows, safety, emergencies, parser, full-level bot runs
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

Safety checks (`checkSafety`): any aircraft on the ground inside a runway strip while another
aircraft is taking off or landing on that runway is a runway incursion (game over); ground
collisions on runways, near mid-air collisions and fuel exhaustion also end the game. Airborne
separation loss, wake turbulence, go-arounds and delays cost points (`PENALTY`, `REWARD`).

## Extending

- **New airport:** add a builder function in `src/sim/airports/index.ts` (design in a local frame,
  rotate to the real heading), register it in `AIRPORTS`, and add a level that uses it. The test in
  `tests/airports.test.ts` checks every gate can reach the departure runway and every arrival exit
  can reach every gate; `tests/levels.test.ts` has a bot play the level end to end.
- **New level:** add a `LevelDef` to `LEVELS`. Emergencies are scheduled with `{ at, kind }`.
- **New command:** add it to `CommandKind`, `COMMAND_LABELS`, `COMMAND_KEYS`, `available()`,
  `issue()` and `phraseFor()`, and a pattern in `phraseology.ts`.
- **New renderer** (e.g. a 3D tower view): implement `GameRenderer` from `src/ui/renderer.ts`.
- **Voice input:** implement `SpeechInput` from `src/ui/voice.ts` (e.g. a local Whisper server) and
  pass the transcript to `parseCommand`, which already handles spoken digits and telephony callsigns.
