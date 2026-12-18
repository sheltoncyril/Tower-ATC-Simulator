# The bot

`src/bot/controller.ts` is an automated tower and ground controller. It exists to prove that every level
can be finished as it is, by a careful player, and to find the places where the game gets in the way of
that (a stuck aircraft, an unfair penalty). Levels are never made easier for it.

## How it plays

- **It sees what a player sees.** It reads only the public `Game` API that the strips, labels, radio log and
  scope are drawn from: aircraft positions and phases, `available()` instructions, wake timers, runway
  blockers, the inspection vehicle's strip. No private fields, no random number generators, no knowledge of
  scheduled emergencies or weather.
- **It talks on the radio.** Every instruction is a typed transmission built from the radio box's own
  suggestions (`suggest.ts`), such as "SWA123, runway 27, cleared to land", and goes through
  `parseCommand` like anything a player types. A transmission the parser reads as anything other than what
  was meant is recorded as a radio error, and the tests fail on it.
- **It is careful, not fast.** It clears a landing inside 4 km, takes off only with the runway (and any
  runway crossing it) free, no arrival inside 5.5 km, the wake timer at zero and no go-around in progress,
  crosses runways only with room on the far side, and sequences taxiing traffic before it meets head-on.
  Emergencies get priority on the ground and in the air. After a runway change it re-taxis the queue from
  the back. Where it chooses to be more cautious than the rules (no departure off a close parallel while an
  arrival on it is inside 7 km), the code says it is the bot's choice, not a game rule.

Its scores are the floor a careful controller reaches, not the best possible: it loses most of its stars to
delay, because it holds departures rather than risk a penalty.

## Where it runs

- In the game: **Autoplay** (top bar, `Shift + A`, or the quick settings panel on a phone) hands the tower to
  the bot. `src/bot/autoplay.ts` runs it from the screen's frame loop, once per game second at any speed; the
  player can take over at any time. A shift autoplay touched is not autosaved and never sets a best score.
  Not offered in the tutorial or multiplayer.

- `tests/levels.test.ts`: every level, on its own seed and one other, must be won with no radio errors.
- `npm run soak`: many shifts of every level on seeds spread over the range the game picks from
  (`SOAK_SEEDS`, default 10, `SOAK_LEVELS`, `SOAK_FIRST`). Results go to `soak-results/results.jsonl`
  and `soak-results/report.md`; the command fails if any shift was not won.
- `.github/workflows/soak.yml`: the soak weekly (25 shifts per level) and on demand, with the report in the
  run summary.
- To see what happened in one shift:
  `LEVEL=lax-rush SEED=8525 npx vitest run -c tests/soak/vitest.config.ts watch` prints its radio log
  (`GREP`, `FROM` filter it) and what every aircraft left was doing. `BOT`, `T` and `CMDS` stop the bot
  and try other instructions by hand (see `tests/soak/watch.soak.ts`).

## Results (v0.22.0, 10 shifts per level)

All 170 shifts won. Penalties over all of them: 6 for keeping a medical emergency waiting on the ground and
2 for two aircraft meeting head-on on a taxiway.

| Level | Won | Stars (3/2/1/0) | Avg score | Avg penalties | Avg delay | Avg length |
| --- | --- | --- | --- | --- | --- | --- |
| san-day | 10/10 | 6/4/0/0 | 721 / 800 | 0 | -82 | 14 min |
| dub-morning | 10/10 | 10/0/0/0 | 1003 / 1000 | 0 | 0 | 15 min |
| san-marine | 10/10 | 0/10/0/0 | 859 / 1100 | 0 | -391 | 19 min |
| san-santa-ana | 10/10 | 0/8/2/0 | 931 / 1200 | -6 | -281 | 22 min |
| lgw-summer | 10/10 | 0/0/10/0 | 882 / 1400 | 0 | -539 | 29 min |
| lga-crossing | 10/10 | 0/2/8/0 | 795 / 1200 | 0 | -426 | 23 min |
| blr-morning | 10/10 | 9/1/0/0 | 1382 / 1400 | 0 | -185 | 29 min |
| muc-west | 10/10 | 6/4/0/0 | 1473 / 1600 | 0 | -347 | 42 min |
| lga-storm | 10/10 | 0/10/0/0 | 1114 / 1400 | 0 | -544 | 46 min |
| lax-south | 10/10 | 0/3/7/0 | 1104 / 1600 | 0 | -532 | 27 min |
| lhr-westerly | 10/10 | 7/3/0/0 | 1715 / 1800 | -2 | -478 | 45 min |
| cdg-west | 10/10 | 0/2/8/0 | 1069 / 1600 | 0 | -579 | 33 min |
| fra-west | 10/10 | 9/1/0/0 | 1555 / 1600 | 0 | -255 | 33 min |
| sin-monsoon | 10/10 | 7/3/0/0 | 1552 / 1600 | 0 | -348 | 61 min |
| dxb-night | 10/10 | 0/0/10/0 | 987 / 1600 | 0 | -631 | 32 min |
| lax-rush | 10/10 | 4/6/0/0 | 1795 / 2000 | -12 | -612 | 37 min |
| dxb-sandstorm | 10/10 | 0/10/0/0 | 1632 / 2000 | 0 | -693 | 44 min |

## Game bugs it found (fixed in v0.22.0)

- After a wind change (San Diego, Santa Ana wind), "runway 09, taxi" to a departure that had been told to
  hold position was heard as "continue taxiing" (`TaxiRules.normalize`), so it carried on toward 27 and met
  the queue turning around, nose to nose for good. Half the Santa Ana shifts never ended.
- The inspection vehicle's close-call and near-collision checks counted traffic on an open parallel runway
  (LAX 25L landings past Ops 1 on 25R), costing 150 points for normal operations.
- The runway counted as free for Ops 1 while a departure that had just lifted off was still low over it,
  short of the vehicle's entry point; the departure then passed over the vehicle for a close call.
- Munich and Singapore exits were mirrored along the runway (`buildParallelPair`): an exit met the runway up
  to 2.6 km from its own hold line, so arrivals drove back up the runway to turn off and the next arrival had
  to go around. `tests/airports.test.ts` now checks every exit meets the runway beside its hold line.
