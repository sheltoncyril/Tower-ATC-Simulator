# Tower ATC Simulator

A browser game where you are the tower controller at real airports. Clear aircraft to land and take
off, taxi them safely across runways, keep things moving, and handle emergencies. Bad calls cost
points; a serious incident (runway incursion, collision, near mid-air, fuel exhaustion) ends your
shift.

**Play:** https://twr.h0ld.me/

## Airports and shifts

| Shift | Airport | Difficulty | What it teaches |
| --- | --- | --- | --- |
| Tutorial | KSAN San Diego | Guided | Landing clearance, taxi, line up and wait, takeoff, typed radio calls |
| Sunny afternoon | KSAN | Easy | Sharing one runway between arrivals and departures |
| Marine layer | KSAN | Easy | Wet runway, medical and low-fuel emergencies |
| Santa Ana wind shift | KSAN | Medium | Changing the runway in use from 27 to 9 when the wind swings to a tailwind |
| Land 22, depart 13 | KLGA LaGuardia | Medium | Crossing runways, runway crossings, the intersection |
| Thunderstorms | KLGA | Hard | Windshear go-arounds, engine failure, rejected takeoff |
| South complex | KLAX Los Angeles | Hard | Close parallels, every arrival crosses the departure runway, wake turbulence |
| Evening rush | KLAX | Expert | Peak traffic plus three emergencies |
| Monday morning | EIDW Dublin | Easy | Parallel runways with ICAO phraseology |
| Summer Saturday | EGKK Gatwick | Medium | Mixed-mode single runway, departures in the gaps |
| West flow | LFPG Paris CDG | Hard | Outer runway landings cross the inner departure runway |
| Startbahn West | EDDF Frankfurt | Hard | Departures from 18 climb through the 25C missed approach |
| Westerly operations | EGLL Heathrow | Hard | Terminal 4 crossings of the departure runway |
| Morning bank | VOBL Bengaluru | Medium | Widely spaced parallels, long taxi routes, a medical emergency |
| Westerly afternoon | EDDM Munich | Medium | Independent parallels, high volume, departure engine failure |
| Monsoon squalls | WSSS Singapore Changi | Hard | Gusts, wet runway, windshear, medical and engine emergencies |
| Midnight bank | OMDB Dubai | Hard | Mostly heavies, departures cross 30L right by its threshold |
| Sandstorm | OMDB Dubai | Expert | Low visibility, gusts, fuel emergency, engine failure, rejected takeoff |

Layouts are simplified versions of the real airports (runway headings and the overall shape are
right, taxiway names are approximations). Not for real-world navigation.

## How to play

- Click an aircraft or its flight strip to see the instructions it can take, or press the shortcut key.
- Or type real phraseology in the radio box, e.g. `SWA123 runway 27 cleared to land`,
  `Southwest one two three, cross runway two two`, `DAL45 line up and wait`.
- Arrivals (blue) need a landing clearance before 1 NM, then a taxi instruction once they vacate.
- Departures (orange) taxi to the holding point, then line up and wait / cleared for takeoff.
- Taxi routes stop at hold lines before every runway: give the crossing clearance when it is safe.
- Ground instructions while taxiing: **hold short of** a taxiway (`DAL45 runway 27 taxi via B, hold short
  of B3`, or `DAL45 hold short of B3` on the way, key **O**; any taxiway the route turns onto or crosses,
  picked with Left / Right), **follow** traffic (**F**), **give way to**
  traffic at ICAO airports (**W**) or **behind** traffic at US airports (**B**), and **expedite** (**E**:
  "taxi without delay" / "expedite taxi", or "cross runway 22 without delay"). Resume with "continue
  taxiing" (**C**) at US airports; ICAO phraseology has no "continue taxi", so there you re-issue the
  taxi instruction (**T**).
- Two aircraft meeting head-on on a taxiway both stop and ask for instructions: tell one to give way
  (or pass behind / follow), or tell one to continue and the other waits. At junctions pilots give way
  to traffic on their right (SERA.3210).
- Emergencies (red) need priority.

Keys: `]` / `[` next / previous aircraft, `Tab` moves between controls, `Space` pause, `1`-`4` speed, `Enter` radio box, `Esc` deselect, `?` help.

**Autoplay** (top bar, `Shift + A`, or the quick settings on a phone): the bot from `src/bot` works the
tower while you watch, giving every instruction on the radio. Press **Take over** to play on yourself.
A shift autoplay touched is not saved to continue later and does not count for best scores.

## Listen to the readbacks

Like real pilots, the simulated ones occasionally read an instruction back wrongly: they drop the
"hold short" from a taxi clearance or read back the wrong landing runway. Listen to the radio log.
Press **N** (or say "negative") within 20 seconds to correct it. A missed hold-short readback means
the pilot will cross the runway without clearance.

## Voice control

Press the mic button (or **V**) and speak like a controller: "Speedbird two four one, runway two
seven right, cleared to land". The transcript goes through the same parser as typed commands.

- **Browser speech recognition** works out of the box in Chrome and Edge. Audio is processed by the
  browser vendor's service.
- **Local Whisper server** keeps audio on your own computer. Run
  [whisper.cpp](https://github.com/ggml-org/whisper.cpp)'s server, e.g.
  `whisper-server -m models/ggml-base.en.bin` (listens on `http://127.0.0.1:8080`, endpoint
  `/inference`), then choose *Local Whisper server* in the menu settings. Any OpenAI-compatible
  `/v1/audio/transcriptions` server also works. Press the mic once to start recording and again to
  send. The game sends the callsigns on frequency, the runways and the taxiway names as Whisper's
  prompt, which makes ATC transcripts much more accurate.

## Replay

When a shift ends, **⟲ Replay** plays back the last two minutes: positions, radio calls and score as they were. Drag the slider to scrub, Space to pause, and **Back to results** to return. It is a good way to see exactly how an incident built up. Instructions are off while watching.

## Radio realism

On busier shifts the frequency behaves like a real one, rarely: now and then a call is **blocked** by another station and the pilot asks you to say again, and once in a long while two **similar callsigns** (say SWA2231 and SWA2213) share the frequency and the wrong one answers. Catch it with "negative" (N).

## Closures and inspections

Some shifts open with a taxiway closed by NOTAM (red dashes on the map). On LaGuardia and Gatwick a pilot may report a bird strike or debris: airport operations then need the runway for an inspection. Stop clearing aircraft onto it, send close-in arrivals around, and wait for Ops 1 to drive the runway and report it open.

## Weather

Each shift has live weather. The wind drifts and gusts, fronts and fog come and go on a script, and
thunderstorm cells drift across the radar picture. The corner panel shows the coded METAR, the ATIS
letter (it advances on a significant change) and the head and crosswind on each runway in use.
Pilots won't take off into a storm cell and will go around for one on final. Below 600 m visibility
or a 200 ft ceiling, **low visibility procedures** start: arrivals are spaced 6 NM apart, taxiing
slows down, and a departure must not roll once an arrival is inside 2 NM (the ILS sensitive area).

## Multiplayer (experimental)

Two people can work one airport together, split the way a real tower is: **Tower** owns the
runways (landing and takeoff clearances, line up, go-arounds and every runway crossing) and
**Ground** owns the taxiways. Strips show who is working each aircraft (TWR/GND).

It is peer to peer over WebRTC, with no game server. The host picks a shift and a position and
gets an invite code; the other player pastes it under **Join a shift** and sends back a reply
code. Public STUN servers (Google, Cloudflare) help the two browsers find each other through home
routers. When a firewall blocks a direct link, the game falls back to a relay (Cloudflare's TURN
service), which passes the encrypted game traffic between you; the game says which way you are
connected. Under **Connection settings** you can also enter a TURN relay of your own. The host's
browser runs the simulation and streams it to the guest. The codes contain your network address,
so only share them with the person you are playing with. How the relay is set up and kept safe is
in [docs/RELAY.md](docs/RELAY.md).

## Versions and releases

Each release is a `vX.Y.Z` tag with notes and a one-file download on the
[releases page](https://github.com/sheltoncyril/Tower-ATC-Simulator/releases). The menu shows the
version you are playing. Changes are listed in [CHANGELOG.md](CHANGELOG.md); how to cut a release is
in [docs/RELEASING.md](docs/RELEASING.md).

## Development

```bash
npm install
npm run dev          # local dev server
npm test             # unit + scenario tests (vitest)
npm run check        # lint (Biome), typecheck and unit tests: run before pushing
npm run test:coverage # unit tests with sim coverage (fails under the thresholds)
npm run e2e          # browser smoke tests (Playwright) against a production build
npm run soak         # the bot plays many random shifts of every level and writes soak-results/report.md
npm run build        # type-check and build to dist/
npm run build:single # also produce dist-single/index.html, the whole game in one file
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code is organised and how to add
airports, levels, commands, renderers and voice input.

### Deploying

The game lives at **https://twr.h0ld.me** on Cloudflare (`wrangler.jsonc`, a static-assets Worker
serving `dist/`), and the multiplayer relay at `jetway.h0ld.me` (`relay/`). Cloudflare Workers Builds
deploys both from `master` on every push; there are no Cloudflare credentials in GitHub. Setup and
safety notes are in [docs/RELAY.md](docs/RELAY.md).

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests with coverage, both builds and the
browser smoke tests on every push and pull request. A weekly soak (`.github/workflows/soak.yml`, also
runnable by hand) has the bot play many random shifts of every level; see [docs/BOT.md](docs/BOT.md). The old GitHub Pages address only serves a page
that forwards to twr.h0ld.me (`redirect/`, `.github/workflows/deploy.yml`).
