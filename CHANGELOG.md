# Changelog

All notable changes to the game. Versions follow [Semantic Versioning](https://semver.org/):
MAJOR for changes that break saved settings or multiplayer between versions, MINOR for new
features (guests must run the same MAJOR.MINOR as the host), PATCH for fixes. Each released version
is a `vX.Y.Z` tag on `master` with a GitHub Release whose notes are the section below.
See [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

## [0.1.0] - 2026-12-08

First tagged release.

### Airports and shifts
- 12 airports with simplified real layouts: San Diego, LaGuardia, Los Angeles (US, FAA rules) and
  Heathrow, Gatwick, Dublin, Frankfurt, Paris CDG, Munich, Singapore, Dubai, Bengaluru (ICAO rules).
- Shifts from tutorial to expert, scripted emergencies, live METAR/ATIS weather with storm cells,
  fog and low visibility procedures, day and night.

### Controlling
- Click menus, keyboard shortcuts and typed phraseology (FAA or ICAO by airport); optional local
  Whisper voice input.
- Taxi instructions: hold short of a taxiway, follow, give way (ICAO) / behind (FAA), expedite,
  head-on and converging traffic rules (SERA.3210).
- ICAO conditional line-up: "behind the landing A320, line up and wait behind", only with the
  traffic in sight and first to pass (Doc 4444 12.2.7). Not available in the US (7110.65 3-9-4).
- Readback errors to catch with "negative", very rare blocked transmissions and similar callsigns.
- Taxiway closures by NOTAM and runway inspections after bird strikes or debris.

### Rules (cited in docs/RULES.md and encoded in tests)
- Line-up behind a landing aircraft only once it has passed (Doc 4444 7.6.3.1.3.2); no line up and
  wait once an arrival is cleared to land (FAA 3-9-4 ¶3.a.2).
- Anticipated ICAO landing clearances (Doc 4444 7.10.2); FAA daylight 6,000 ft landing rule (3-10-3).
- Departure behind departure: runway end (ICAO 7.9.2) or airborne 6,000 ft ahead (FAA 3-9-6).
- Wake turbulence intervals, threshold go-around rule, line up and wait limits, handoffs.

### Interface
- Map, flight strips, radio log, debrief lessons, replay of the last two minutes.
- Design system, layouts for every screen size, touch controls, optional 8-bit style, keyboard
  play and screen-reader labels.
- Experimental 3D tower view and peer-to-peer multiplayer (Tower and Ground).
- The version is shown in the menu, and multiplayer warns when host and guest run different versions.
