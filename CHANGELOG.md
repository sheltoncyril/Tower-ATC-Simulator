# Changelog

All notable changes to the game. Versions follow [Semantic Versioning](https://semver.org/):
MAJOR for changes that break saved settings or multiplayer between versions, MINOR for new
features (guests must run the same MAJOR.MINOR as the host), PATCH for fixes. Each released version
is a `vX.Y.Z` tag on `master` with a GitHub Release whose notes are the section below.
See [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

## [0.23.0] - 2026-12-18

### Added
- Autoplay: watch the bot run the tower. Turn it on from the top bar (Shift + A) or, on a phone, the quick
  settings panel. The bot's instructions go out on the radio like typed ones, a banner over the map says it
  has the tower, and Take over hands it back. A shift autoplay played any part of is not saved to continue
  later and does not count for best scores. Not offered in the tutorial or multiplayer.

## [0.22.0] - 2026-12-18

### Added
- A bot that plays the game (`src/bot`): an automated controller that sees only what a player sees and
  gives every instruction as a typed radio call, through the same parser as the radio box. The unit tests
  have it finish every level on two shifts each, and `npm run soak` (weekly in CI) has it play many random
  shifts of every level and report any it could not finish. See docs/BOT.md.

### Fixed
Found by the bot, without making any level easier:
- After a wind change at a US airport, "runway 09, taxi" to a departure that had been told to hold position
  (or had stopped for traffic) was heard as "continue taxiing": it carried on toward the old runway, met the
  queue turning around, and the two ended up nose to nose for good. It now re-taxies it to 09.
- Landings and takeoffs on an open parallel runway cost 150 points as a "close call" with the inspection
  vehicle on the other runway (Los Angeles, Heathrow, Dubai). Only traffic on a runway the inspection closes,
  or over the inspected runway, counts now.
- Ops 1 could be let onto a runway as "free" while a departure that had just lifted off was still low over
  it, short of where the vehicle goes on, and the departure then passed over it for a close call. The runway
  is not free until the departure is past that point or above 300 ft.
- At Munich and Singapore the runway exits were drawn mirrored along the runway: an exit met the runway up to
  2.6 km from its own hold line, so arrivals rolled to the far end and drove back up the runway to turn off,
  and the next arrival (an emergency, sometimes) had to go around.

## [0.21.8] - 2026-12-18

### Fixed
- Frankfurt's southern runway 07R/25L had no taxiways at all. It now has taxiway M alongside it, with exits
  M2, M4 and M6, and the M8 crossing of 25C to the apron, so an emergency can land there and taxi in, and
  aircraft can taxi out to it. Dublin's crosswind runway 16/34 was cut off the same way. It now joins the apron
  by N4 and N (the AIP's entry points for runway 16 departures) and by S, which crosses 10R/28L near the
  28L threshold.
- A new test checks that every runway drawn at every airport is joined to the gates by taxiways.

## [0.21.7] - 2026-12-18

### Fixed
- An arrival that vacated a runway on the far side of the airfield could not taxi in: the gate was picked from
  every free stand, including ones it had no taxi route to. A PAN PAN landing on Heathrow 27L, off at L, was
  sent to a Terminal 5 stand and could only answer "unable to find a route". Arrivals are now given a free
  gate they can reach (at Heathrow, a Terminal 4 stand), or, with all of those taken, one a departure is about
  to leave. The taxi route options shown after vacating use the same gate.
- New tests check every exit of every runway an emergency could land on, at every level, taxis to a gate, and
  that every gate reaches each departure runway a level uses.

## [0.21.6] - 2026-12-10

### Added
- Settings has a Pilot voice picker: Varied (each aircraft its own voice), Device default, or any single
  English voice on the device. Choosing one plays a sample, so a voice that clicks or pops can be avoided.

### Fixed
- In Firefox and Firefox-based browsers (such as Zen), pilot calls ended with a loud pop. The voices there
  come from the operating system, and the ones picked for variety popped. These browsers now use the
  device's default voice by default, driven as before 0.14.0 (the engine's own volume at full volume, no
  forced voice or language). Varied voices are still one click away in Settings.

## [0.21.5] - 2026-12-10

### Fixed
- Pilot voices and the radio kept talking after you paused or the shift ended. Pausing (or the end of the
  shift) now stops the call being spoken and drops the queued ones; they are still in the radio log. After
  you resume, only new calls are spoken. A tutorial step that stops the clock while you read is not a pause,
  so its call still plays.
- Players still heard a loud pop at the end of every pilot call. The squelch click and radio hiss around
  each call (added in 0.14.0) are gone, and the soft beep that announced each call before 0.14.0 is back.

## [0.21.4] - 2026-12-10

### Fixed
- The click after every instruction you send (and when you pick a strip) was a harsh square-wave tick,
  several times louder than anything else in the radio sound. It is now a soft, quiet tick, about a
  twentieth of the old energy.
- The squelch click at the start and end of each pilot call is now barely audible, a tenth of the 0.21.2
  level, and fades in over a few milliseconds instead of starting with a hard pop.
- Every effect, these clicks included, goes through the volume slider; that is unchanged.
- Pilot voices are a tad faster than in 0.21.2: 0.93x to 1.05x of the device voice's own speed (was 0.88x
  to 1x).

## [0.21.3] - 2026-12-10

### Fixed
- While Ops 1 waited for a runway inspection, the map drew the runway yellow and the tag said
  "INSPECTION DUE", so it looked open until the vehicle went on. The runway is closed from the moment
  operations ask for it (a reported bird strike or debris must be checked before anyone else uses it), and
  now it looks it: red on the map, "RWY CLOSED · OPS 1 WAITING", a "RWY CLOSED" tag on departure and final
  strips for it, and a reminder when you hold Ops 1 short.
- Letting Ops 1 onto the runway just after a departure had passed its entry point counted as a vehicle
  incursion and could end the shift. A departure beyond the vehicle by 300 m and going away is no longer in
  its way.

## [0.21.2] - 2026-12-10

### Fixed
- Pilot voices spoke far too fast. They now talk at a calm, clear radio pace (0.88x to 1x of the
  device voice's own speed, instead of 1.05x to 1.3x), and a pilot in an emergency only speeds up a
  little.
- The squelch click at the start and end of every pilot call was too loud. It is now a quarter of its
  old level and shorter, so it frames the call without drowning it. It still follows the volume slider.

## [0.21.1] - 2026-12-10

### Fixed
- Taxi sequencing offered "follow" and "behind" (or "give way") together whatever the traffic was
  doing. Now only the words that fit are offered: an aircraft already ahead of you going your way gets
  "follow" only; one crossing your route or coming toward you gets "behind" (US) / "give way"
  (elsewhere) only; one joining your route at a junction gets both. A typed "follow" for crossing or
  head-on traffic is queried by the pilot. The guide explains the difference.

## [0.21.0] - 2026-12-10

### Fixed
- Aircraft could pass the inspection vehicle with nothing happening, for example landing on runway 22 at
  LaGuardia while Ops 1 sat on the runway 13 intersection, because an aircraft still in the air over the
  vehicle was ignored. Now:
  - An aircraft hitting the vehicle is a collision, and the shift ends.
  - A takeoff, a landing, or an aircraft below 200 ft passing within 150 m of it is a serious incident, and
    the shift ends.
  - Within 400 m it is a close call and costs 150 points.
- A crew cleared to land with the vehicle on its runway, or crossing it at an intersection, now sees it and
  goes around, as it would for an aircraft on the runway. In fog it doesn't see it in time.

### Changed
- A runway that crosses the one being inspected is closed only if the inspected section reaches the
  intersection. Otherwise it stays in use.

## [0.20.0] - 2026-12-10

### Expedite only when it matters
- "Expedite" / "without delay" is for when prompt compliance is needed (FAA Pilot/Controller Glossary).
  It now counts as justified with traffic on final (6 NM) for the runway being vacated or crossed, a
  departure waiting for that runway, or aircraft taxiing right behind or waiting for the expedited one.
  The first two unjustified expedites in a shift get a note; each one after costs 5 points.

## [0.19.0] - 2026-12-10

### Added
- A paused shift now says so. The map dims and a "Paused" card appears in the middle until you resume with
  its Resume button, Space, Enter or Esc, so a pause can no longer be mistaken for a frozen aircraft.
  Resuming goes back to the speed you paused from. The card stays out of the way of replays, tutorial
  steps waiting for Next, the end of a shift and multiplayer guests (the host keeps the clock).

## [0.18.1] - 2026-12-10

### Fixed
- Conditional line-up ("behind the departing …, line up and wait behind", ICAO airports only) was
  offered behind an aircraft that was only lined up and waiting. It is not departing yet and may
  never go, so it can't be the condition (Doc 4444 12.2.7). It is now offered once that aircraft is
  cleared for take-off.
- A second aircraft at the same holding point can't be given a condition, a line-up or a take-off
  clearance while another one there already holds a conditional line-up (one movement at a time).
  A pilot whose condition is met but finds someone in position on the runway now holds short and
  says so, instead of lining up into them.

### Added
- When "line up behind" is not available but you might look for it, the instruction popup says why,
  and so does pressing Y: at US airports it doesn't exist (7110.65 3-9-4 ¶1), and at other airports
  the reason above is named.

## [0.18.0] - 2026-12-10

### Changed
- Runway inspections now check only the part of the runway the report points to, as airport operations do,
  not always the whole length. A bird strike on the climb-out is checked where the aircraft lifted off, a
  debris report from a landing aircraft around midfield, and a stop on the runway along the stretch where
  it braked. The vehicle names the section ("request to proceed on runway 27 from B7 to B2"), goes on at
  that taxiway, and the section is shaded on the map. Shorter checks give the runway back sooner. The
  whole runway is still closed while the vehicle is on it.

## [0.17.1] - 2026-12-10

### Fixed
- Ramp deadlock: a conditional push ("push back after the aircraft passing behind") and telling that
  aircraft to give way to the pushing one left each waiting for the other, with no way out. The pilot
  now queries the give way ("confirm give way to the ...? We understood it was told to push back after
  we pass"), it is not taken, and it costs 20 points for a conflicting instruction. A plain pushback
  approval (P) on a conditional push now drops the condition, so a wait like this can always be broken.

## [0.17.0] - 2026-12-10

### Added
- Invite a partner into a shift you are already playing. Quick settings now have a **Multiplayer**
  section: **Invite a partner into this shift** makes an invite code without stopping the shift, you pick
  Tower or Ground, and your partner joins the shift as it is (choosing **Join a shift** on their menu).
- Swap Tower and Ground mid-shift. Either player asks from the Multiplayer section (or the position
  badge in the top bar); the other sees **Swap positions?** and agrees or keeps their position (Esc, or no
  answer within 30 seconds, means no). The host makes the change, so both screens always agree. Every
  flight stays where it is.
- Reconnect from inside the shift: **Invite them back** / **Rejoin the host** after a lost link, and
  **Reconnect with a new code** to start a misbehaving link over. Positions are kept, swaps included.

### Fixed
- The top bar no longer rebuilds its buttons on every frame, which could swallow a click on the
  position badge or Reconnect.
- Keys pressed while a dialog is open over the shift no longer issue instructions behind it.

## [0.16.0] - 2026-12-10

### Added
- Quick settings during a shift. A **Settings** button in the top bar opens a panel with sound on / off,
  a volume slider, pilot voices on / off and the display style, so nothing needs a trip back to the menu.
  The button shows a crossed-out speaker while the sound is off.
- Volume keys: **,** and **.** turn the volume down and up in steps of 10%, and **Shift + M** turns sound
  off and on. The panel shows the new level for a moment after each key.
- A volume slider in the menu's Settings too. Volume, sound on / off and pilot voices are kept in this
  browser, and pilot voices follow the volume as well as the sound effects.

### Changed
- The menu's "Sound effects" switch is now "Sound": it always turned pilot voices off as well.

## [0.15.0] - 2026-12-10

### Added
- A beginner's guide for people who have never seen a control tower. The help button is now a labelled
  **Guide** button (or press **?**), with pages you move through by clicking or with the arrow keys:
  Start here (what a tower controller does and the life of an arriving and a departing flight, step by
  step), Map key (every symbol and colour on the map, drawn in the map's own colours), Flight strips
  (each part of a strip and every status code such as `RDY 27`, `LUAW 27`, `CLR RWY`), Instructions
  (what each instruction does and when to use it, with radio examples), Weather box (the live METAR
  decoded group by group in plain words), Words and abbreviations (a glossary), Points and penalties, and
  Keyboard. The shift pauses while it is open and **?** reopens it on the last page.
- Clickable legends where you need them: a **Map key** button under the zoom controls, a **Decode**
  button on the weather box, a "What do strips mean?" link under the strips, an "Open the guide" button
  on every tutorial step, and a "New to air traffic control?" button at the top of the menu's How to play.
- Hovering any instruction button now says what it does, not only its name and key.

### Changed
- The tutorial explains more before asking you to act: two new reading steps (the map, then a flight
  strip) and plainer words for terms like hold line, go around and readback.

## [0.14.0] - 2026-12-10

### Changed
- Pilot voices sound like different people on a radio, not one robot. Each aircraft keeps its own voice,
  pitch and pace for the whole shift, picked from the voices on your device (natural and neural voices
  first, novelty voices never). Airlines get an accent from home when the device has one: Speedbird and
  easyJet sound British, Qantas Australian, Air India Indian, Shamrock Irish.
- Calls are read the way pilots say them: "runway two seven left", "via Bravo, Charlie one", "QNH one zero
  zero five", and flight numbers in group form in the US ("Southwest twelve thirty-four", FAA JO 7110.65
  2-4-20) and digit by digit elsewhere ("Speedbird two five six").
- Each transmission opens and closes with a squelch click and a faint radio hiss; with voices on, this
  replaces the old notification beep. A pilot in trouble talks a little faster and higher.
- Settings has a "Hear a sample" button to try the voices, even with pilot voices off.

## [0.13.1] - 2026-12-10

### Fixed
- Deadlock on the ramp: a push held most of the way out, with taxiing traffic stopped behind it, could
  never be finished. After P the tug waited for the stopped traffic, the traffic waited for the tug, and
  the held aircraft only offered "hold position". A push resumed part-way now goes on past traffic that
  is standing still (it is waiting for the push), and still waits for traffic that is moving.

## [0.13.0] - 2026-12-10

### Changed
- Runway inspections now need your clearance, as in real life. After a bird strike or a debris report the
  airport operations vehicle, Ops 1, waits beside the runway and calls you: "Tower, Ops 1, holding short
  of runway 27, request to proceed on runway 27 for a runway inspection". Its strip sits at the top of the
  strip bay and the vehicle shows on the map. Select it (arrow keys, the strip, or the map) and press
  **X** to let it on ("Ops 1, proceed on runway 27", or "enter runway 27, report vacated" outside the US),
  **H** to hold it short, or **R** to send it off the runway again when traffic needs it. You can also
  type it: "Ops 1, hold short of runway 27". When it is done it reports what it found.
- Letting the vehicle onto a runway that is not free (traffic on it, lined up, or cleared to land, take
  off or cross) costs 150 points, and a takeoff or landing reaching it ends the shift. Leaving it waiting
  with the runway free for 45 seconds counts as a delayed inspection.

## [0.12.3] - 2026-12-10

### Fixed
- The radio log can be scrolled back. It used to jump to the bottom every frame, so earlier calls could
  not be read. Now it stays where you scrolled while new calls arrive, and a "new" button counts them and
  jumps back to the latest. Works with the mouse wheel, touch (phone Radio tab) and the keyboard:
  Page Up / Page Down scroll it (even while typing, and from the phone Strips tab they open Radio), End
  returns to the latest.

## [0.12.2] - 2026-12-10

### Fixed
- Holding a push (H) before taxiing traffic reached it still cost 30 points when that traffic stopped
  for the tug standing in the taxilane. A held push is a known, stationary obstruction: the taxiing
  aircraft now stops short and asks for instructions, with no penalty, and resuming the push (P) with it
  already stopped is not a conflict either.

## [0.12.1] - 2026-12-10

### Changed
- Multiplayer: every 10 seconds the host also sends the whole game state, not just the changes, so the
  joining player's copy is fully refreshed regularly even if something ever went wrong.

## [0.12.0] - 2026-12-10

### Added
- A **Game info** screen for debugging and bug reports: the version and commit, where the game is
  served from, the multiplayer link (your position, direct or through the relay, relay-only test mode,
  candidate types, round-trip time, data sent), a one-press relay test, frame rate and frame times, the
  shift's seed and sim time, what is saved in this browser, 3D (WebGL) and other browser support, and any
  recent errors. Open it with the info button (or `I`) during a shift, or **Game info** at the foot of
  the menu. **Copy diagnostics** puts it all on the clipboard as plain text. Passwords, relay credentials
  and network addresses are never shown or copied.

## [0.11.1] - 2026-12-10

### Fixed
- Multiplayer no longer gives up on a short network blip. The game shows "Reconnecting…" and waits up to
  15 seconds for the link to come back by itself.
- If the link is lost for good, the host can invite the other player back into the same running shift
  ("Invite again", or the Reconnect button at the top). The other player rejoins with everything back in
  step, including the whole radio log.

## [0.11.0] - 2026-12-10

### Changed
- Multiplayer sends far less data. The host now sends only what changed since the last update, with
  numbers rounded to what the screen can show, ten times a second (the joining player's screen smooths
  in between). A busy airport now uses about 30 MB an hour of play instead of about 470 MB. Both players
  need this version.

## [0.10.3] - 2026-12-10

### Fixed
- Multiplayer looks smooth for the player who joins. The host now sends twenty updates a second instead
  of about seven, and the joining player's screen glides aircraft between updates, with a short buffer
  that soaks up uneven delivery over the relay, instead of jumping each time an update arrives. If the
  connection falls behind, the host skips updates rather than letting delay pile up.

## [0.10.2] - 2026-12-10

### Changed
- The game's only home is now https://twr.h0ld.me/. The old GitHub Pages address forwards there.

## [0.10.1] - 2026-12-10

### Changed
- The multiplayer relay is now switched on, so players behind firewalls can connect. The game also has a
  new home at https://twr.h0ld.me/ (the old address keeps working for now; saved progress stays with the
  address it was saved on).
- To check the relay yourself, open the game with `?relay=force` at the end of the address (for example
  https://twr.h0ld.me/?relay=force). That side then connects only through the relay.

## [0.10.0] - 2026-12-10

### Multiplayer through firewalls
- When a firewall blocks a direct link between the two players, the game now connects through a relay
  (Cloudflare's TURN service) instead of failing. A direct link is still used whenever it works, and
  the radio log says which way you are connected. Relay passwords are fresh for each code and expire
  on their own; the relay key itself never reaches the website.
- **Connection settings** in the Host and Join dialogs let you enter a TURN relay of your own, saved in
  this browser only.
- A failed connection now says whether a relay was tried and what to do next.

## [0.9.0] - 2026-12-10

### Stop a takeoff to save a runway incursion
- If traffic gets onto the runway ahead of a departure that is already rolling, the shift no longer ends at
  once. The incursion costs 150 points, the radio tells you to stop the takeoff, and you can still press **S**
  ("cancel takeoff clearance, traffic on the runway" / "stop immediately"). If the departure stops short of
  the traffic, it is a save.
- The shift still ends if the departure reaches the traffic, overflies it below 200 ft, or the traffic only
  clears less than 300 m ahead of a fast-moving departure.
- Landing aircraft are unchanged: traffic on the runway ahead of a landing is still an immediate serious incident.

## [0.8.1] - 2026-12-09

### Fixed
- The 3D view button did nothing in a tab opened before a new release went live: each release renames
  the 3D view's file, so the old name was gone and the error was swallowed. The 3D code now loads in the
  background when a shift starts, so it keeps working through a release, and if it still cannot load
  the game says to reload the page.
- New browser tests check that the 3D view really draws a scene (sky and ground, not a blank canvas)
  and that a missing 3D file shows the reload message. They now run on the same build that is deployed
  (the one-file build no longer overwrites it).
## [0.8.0] - 2026-12-09

### More control on the ramp
- Hold a push: **H** stops a push that is approved or already moving, wherever the tug is. **P** resumes it.
- Conditional push: **Y** at the gate (or typed "DAL45 behind UAL12 push back approved") approves the push
  to start once the aircraft taxiing behind has passed, however far away it still is.
- Hold short of any taxiway ahead, not only the next one: the popup lists every taxiway the route turns
  onto or crosses, nearest first. Pick one with Left / Right (Shift + Left / Right for a departure whose
  arrows pick its runway entry) and press **O**. Typed "hold short of K" works for crossed taxiways too.

### Fixed
- The strip wait timer started at the push approval and turned red before the engines were even started.
  It now only counts while the crew is waiting for you.

## [0.7.0] - 2026-12-09

### Re-taxi departures after a runway change
- When the wind swings and the runway changes, departures already taxiing or waiting at the old runway
  no longer leave from it automatically. Each crew calls you. Some can accept the tailwind and ask to keep
  the old runway. Others, and every crew once the tailwind is above 10 kt, ask for the new one and will
  refuse to take off on the old one.
- Re-taxi them yourself: "runway 9, taxi", the **Depart from** buttons, or **Shift + Left / Right** then
  **T**. An aircraft at the holding point turns around. One that is taxiing takes the new route from its
  next turn, or can turn around once stopped. Re-taxis may run against one-way taxiways, so watch for
  head-on traffic.
- The runway change completes once nothing is left on the old runway. A crew that keeps it may still
  leave from it before then.

## [0.6.0] - 2026-12-09

### Busier ramps: pushbacks and ground conflicts
- From Medium up, departures start nose-in at the gate and ask for pushback. Approve it with **P**
  (ICAO "pushback approved", US "push back approved"). The tug pushes the aircraft onto the taxilane,
  where it starts its engines for 45 s before asking for taxi, blocking the lane all that time.
- The ground crew won't push into an aircraft taxiing past behind: the push waits and the crew tells
  you. The strip warns you before you approve ("Request pushback at Gate 23, DAL123 taxiing behind").
- A taxiing aircraft that meets a push across its path stops short and reports it. Pilots stop rather
  than collide (AIM 4-3-18), but it costs you 30 points (7110.65 2-1-1, Doc 4444 7.1.1.1). The same goes
  for two aircraft meeting head-on. Give way / behind / follow can now name an aircraft that is pushing.
- Busier traffic by difficulty, not more failures: arrivals get gates past aircraft about to push,
  departures call while arrivals taxi in next to them, and new departures park on an arrival's way in.
  Easy shifts keep taxi-out gates.

### Fixed
- A give way to traffic that had come round behind on the same taxiway could leave both waiting for
  ever (or let one drive through the other). The give way now lapses.
- Heathrow gate C64 sat on the Terminal 4 link, so an aircraft at that gate blocked the link.
- A low-fuel emergency could be lost to a random windshear go-around marked "not your fault". It no
  longer meets random windshear.

## [0.5.0] - 2026-12-09

### Emergencies after takeoff
- Departures can now hit birds or lose an engine on the climb-out. Both are as rare as in reality: about one
  departure in 3,000 hits birds (FAA wildlife strike data), and engine failures are far rarer still.
- Most crews that hit birds report it and continue. Operations then inspect the runway for remains.
  About one in ten comes back with PAN PAN.
- An engine failure calls MAYDAY, climbs to 3,000 ft and asks to return. A heavy dumps fuel first, and a
  narrow-body lands overweight. The aircraft now stays on your frequency instead of vanishing. Acknowledge
  it and alert the fire services with **M** ("roger MAYDAY, fire services alerted, runway 27 available").
  Waiting more than 60 s costs 100 points. Approach brings it back to final a few minutes later, and the
  departure runway is inspected for debris in the meantime.
- Strips and labels show PAN for a bird-strike return.

## [0.4.0] - 2026-12-09

### Rejected takeoffs
- Random rejected takeoffs at the real rate, about one takeoff in 3,000, with the real mix of speeds:
  three in four start at 80 kt or less, about 2% above 120 kt (FAA Takeoff Safety Training Aid). Slow
  ones (configuration warning, master caution) run a checklist and taxi back. Fast ones (engine failure,
  tyre burst, bird strike, fire warning) mean hot brakes, fire services, a tow and a runway inspection.
- New instruction: **alert fire services** (key **M**, or type "fire services alerted"). The crew asks
  for them after a fire warning or a high-speed stop; they only come when you raise the alarm, arrive
  90 s later, and alerting them more than 30 s late costs 100 points.
- Approach holds new arrivals while a disabled aircraft blocks the landing runway.
- **S** (cancel takeoff) works for the whole takeoff roll. US airports say "cancel takeoff clearance,
  (reason)" (7110.65 3-9-11), ICAO airports "stop immediately, I say again, stop immediately"
  (Doc 4444 12.3.4.11). Past V1 the crew replies "unable, continuing". Stopping a rolling aircraft
  with nothing in its way costs 60 points, or 150 at 80 kt or more; stopping it for real traffic earns 25.
- The scripted reject in the hard levels is now a high-speed fire warning (about 90 kt) that needs the
  fire services and a tow.

## [0.3.2] - 2026-12-09

### Fixed
- Two aircraft told to give way to each other waited for ever. Now the second pilot queries it ("confirm give
  way to the …? We understood it was told to give way to us", 14 CFR 91.123(a), SERA.8015(b)(2)) and does not
  obey, with a small penalty (-20) for the conflicting instruction. The same goes for follow and behind.
- A give way, follow or behind can always be cancelled: "continue taxiing" (key C) at FAA airports, or the
  re-issued taxi instruction (key T) at ICAO airports, is offered whenever an aircraft is stopped for one.
- A shift already stuck this way recovers: the pilots report it and ask for instructions, and the resume
  instruction gets one of them moving while the other keeps giving way.

## [0.3.1] - 2026-12-09

### Fixed
- Wake turbulence at Heathrow and Gatwick now follows the UK rules (CAA CAP 493 Section 1 Chapter 3
  ¶9F, Table 4) instead of plain ICAO: a heavy departing behind a heavy needs 4 NM, and the departure
  intervals are measured to the moment the following aircraft is airborne, so its own take-off run
  counts towards the 2 or 3 minutes. The strip's WAKE timer shows when you can clear it to roll.
- Audited every wake interval and distance against FAA JO 7110.65BB (3-9-6, 3-9-7, 5-5-4), ICAO
  Doc 4444 (5.8.3, 8.7.3.4) and CAP 493; the FAA and ICAO values were already right and are now pinned
  by tests with their sources.

## [0.3.0] - 2026-12-09

### Emergencies may land on any suitable runway
- In an emergency the pilot in command decides (14 CFR 91.3 (b); FAA 7110.65 10-1-2, 10-1-3; ICAO Doc 4444
  15.1). Give an emergency on final any runway it can use, including a crossing runway or the opposite end of
  the active one: "runway 13, cleared to land" or "runway 13 approved, continue". Keys: Shift + Left / Right
  picks the runway, L clears it to land there (A: continue). The popup and strip show a "Land on" choice.
- An engine failure asks for the longest runway when the one in use is clearly shorter, and will not accept
  the shorter one while the longer one can be had.
- The aircraft flies a curved join onto the new final, or a left-hand downwind to reverse onto the opposite
  end (drawn on the map in red). Refused when too close in (about 2 NM), with more than 10 kt tailwind or
  35 kt crosswind, a runway too short or closed, or a fuel emergency without fuel for the extra miles.
- Opposite-direction landings: approach holds arrivals for the active end, and a departure that rolls toward
  the emergency inside the 5 NM cutoff is penalised (FAA JO 7210.3 2-1-30).
- On a runway with no taxi route to the gates (a departure-only runway) the aircraft stops and is towed clear.

## [0.2.1] - 2026-12-09

### Fixed
- The arrow at the map edge for an off-screen aircraft showed its distance from the middle of the
  screen, so it disagreed with the strip (for example 2.6 NM on the map, 1.7 NM on the strip). It now
  shows the same figure as the strip for arrivals on final ("1.7NM final": nautical miles along the
  approach to the runway threshold), and miles from the airport for everyone else ("from field").
- How to play explains what the distances mean.

## [0.2.0] - 2026-12-08

### Taxi routes and changing a taxi clearance
- Choose the taxi route, not just the runway: "taxi via A, L, K, S" is understood (FAA 7110.65 3-7-2 ¶1,
  ICAO Doc 4444 12.3.4.7), and the strip and popup offer the real alternatives ("via A S", "via A L K S")
  next to full length / intersection. Keys: Left / Right intersection, Shift + Left / Right route, T taxi.
- Change a clearance while the aircraft taxis: full length to an intersection still ahead (or back), or another
  route. It is issued as a complete new clearance and read back. Once the intersection is behind the aircraft,
  or too close to turn, the pilot says "unable, we are already past B2" and keeps the old clearance.
- The radio box suggests these too ("runway 27 at B2, taxi", "... via B").

### Emergencies
- A PAN PAN never closes the runway. An engine failure that stops on the runway now holds it for about three
  minutes of fire-service checks, and once the aircraft is clear operations inspect the runway for debris.
  A rejected takeoff (engine fire warning) stops for about 90 seconds before it can taxi back.

### Releases
- Merging a version bump to master now publishes the release automatically (tag, notes, one-file game).

### Fixes: runway exits and collisions
- An arrival whose exit is blocked (an earlier arrival still waiting at its end, or a departure holding there)
  no longer drives into it: the crew takes the next free exit and says so ("traffic on B5, we'll vacate at
  B7"), or stops on the runway short of it ("unable to vacate, traffic on B5") and vacates once it moves.
- Clear of the runway follows the real definitions. FAA (P/CG "CLEAR OF THE RUNWAY"): an exiting aircraft
  is clear once all of it is beyond the runway edge and still moving. ICAO: vacated only past the
  runway-holding position. A shift only ends for an incursion when an aircraft is physically in the way.
- Incident reports name both aircraft, what each was doing and where ("SKW4621 (runway vacated, request
  taxi) and DAL1886 (landing rollout) collided on taxiway B5").
- Keyboard exit picking: the exit picked with Left / Right stays the same exit as earlier ones drop out of
  reach (it used to be remembered by position in the list). The assigned exit shows on the strip
  ("exit B7"), in the popup, and in the map data block ("XB7").
- Resumed shifts keep the sub-step time, so they continue exactly like the saved one.

### Radio box autocomplete
- The radio box suggests as you type: callsigns first (code, airline name or flight number), then the
  instructions that make sense for that aircraft right now, worded in the airport's phraseology (FAA or
  ICAO) with real runways, exits, intersections, taxiways and traffic filled in.
- Up / Down pick a row, Tab fills it in, Enter sends, Esc closes the list. Short forms expand into the
  full transmission: "ctl", "cto", "luaw", "ga", "hp", "hs", or the instruction's letter key ("L", "K").
- Typed full sentences and voice input work exactly as before; every suggestion is ordinary text the
  parser reads (a test checks each one at every airport).
- "Hold short of apron" and other whole-word taxiway names are now understood.

### Tower instructions
- "Continue" (FAA 7110.65 3-10-1 a) / "continue approach" (ICAO Doc 4444 12.3.4.15 d) for an arrival
  whose landing clearance must wait, with the number and traffic ahead ("number 2, following a
  Southwest Boeing 737, 2 mile final"). The pilot stops asking for landing clearance, but still goes
  around without one.
- Runway exits: "turn left B7" / "if able, turn left B5" (FAA 3-10-9 a) and "take second right"
  (ICAO / SERA 1.4.20 e), typed or from the exit buttons in the aircraft menu (R = the exit closest to
  the gate). An exit too close for the aircraft to slow down for gets "unable". Without an
  instruction the pilot still picks the first exit it can make.
- Exits can also be given during the landing roll, to an exit still ahead that the aircraft can slow
  down for.
- Take-off clearance while still taxiing: once a departure is within 600 m of its holding point and
  has no runway left to cross (FAA 3-9-10 ¶4; ICAO Doc 4444 7.9.3 lets it be given before the aircraft
  enters the runway), it can be cleared and goes straight onto the runway. Further out, the pilot asks
  you to say again and the reason is shown.
- "Expedite vacating" (ICAO 1.4.20 c) / "exit the runway without delay" (FAA 3-7-2 ¶10) during the
  landing roll: a faster turn-off.

### Saving
- A shift in progress is saved in the browser every few seconds and when the tab is hidden or closed.
  The menu then offers Continue (it starts paused), Start over or Discard. A save from an older
  version of the game cannot be continued and says so. Settings has "Reset progress" (best scores and
  the saved shift; press twice).
- The Menu button and the browser's Back button leave the shift running in the background: Continue
  (or Forward) goes straight back to it. The tutorial is saved too.
- The simulation now runs in fixed 1/60 s steps, so a shift is rebuilt exactly from its seed and the
  instructions given.
- Faster taxi conflict checks (about 2x at LaGuardia).

### Intersection departures
- Departures can taxi to an intersection instead of the full length: FAA "runway 27 at B2, taxi via
  …" (3-9-10 ¶2), ICAO "taxi to holding point runway 27L intersection K" with the TORA in metres (SERA
  1.4.10 m, p). The aircraft menu lists the usable intersections with the distance available; Left /
  Right and T do it from the keyboard. A type that needs more runway says "unable, we need full
  length".
- Line-up and take-off clearances name the intersection; the wake interval behind a heavy or super is
  one minute longer from an intersection (FAA 3-9-7, ICAO 5.8.3.2). In the US, line up and wait at an
  intersection at night is penalised (3-9-4 ¶6).

### Go-arounds
- In low visibility a crew can only see traffic on the runway as far as the visibility. If the runway
  is not clear and you don't send the arrival around, it lands and the shift ends with a runway
  incursion. In good visibility the pilot still goes around on their own, and you are penalised.

### Rule edge cases (from an audit against 7110.65 and Doc 4444)
- An arrival may not cross the threshold behind a departure that has lifted off but is still over the
  runway (ICAO 7.10.1; FAA 3-10-3 ¶1.b, or in daylight 6,000 ft ahead). The pilot goes around, and a
  go-around you give for it now counts as a good call, not "unnecessary".
- Two aircraft lining up at the same point: the second says "unable, traffic in position" (this used to
  end the shift with a collision). In the US a second aircraft in line up and wait at another point is
  penalised (3-9-4 ¶6, ¶8); ICAO multiple line-up stays allowed.
- US crossings (3-7-2 ¶7): entering a runway ahead of a departure that has not passed the crossing point
  or turned, or ahead of a landing aircraft that will not turn off before it, is penalised.
- US phraseology: line up and wait names the closest arrival within 6 miles (3-9-4 ¶4); a landing
  clearance on a close parallel adds "caution wake turbulence, heavy … departing runway 25R" (3-10-3 ¶2).

### Map
- Deselecting an aircraft (Esc or a click on empty map) glides the view back to the airport when it
  had wandered off. A "Back to airport" button appears whenever the airport is out of view; the Home
  key does the same.
- Keyboard only: Down / Up step through the aircraft in strip order (opening the menu and bringing
  the aircraft into view), each instruction has its letter key, Left / Right pick the exit that R
  assigns, + / - zoom and Home goes back to the airport.
- Arrivals on final are listed as callsign buttons on the map's left edge (distance and a clearance
  dot), so a far-out arrival is one click away.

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
  head-on and converging traffic rules (SERA.3210). The sequence can be part of the taxi clearance
  ("runway 13, taxi via B, follow the Delta 737").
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

### Runway use
- Runway change on a wind shift (FAA 7110.65 3-5-1): new San Diego "Santa Ana wind shift" shift. A
  tailwind above 5 kt on runway 27 plans the change to runway 9; approach stops feeding 27, its
  traffic finishes, new departures taxi to 9 and wait until the change completes. Shown as a NOTAM
  tag, announced by the supervisor, and the ATIS letter changes.
- US crossing runways (FAA 7110.65 3-9-8, 3-10-4): a departure may not start its roll, and an
  arrival may not cross the threshold, until traffic on the crossing runway has passed the
  intersection, is airborne and turning, or has finished its landing roll with an exit before it.

### Interface
- Map, flight strips, radio log, debrief lessons, replay of the last two minutes.
- Design system, layouts for every screen size, touch controls, optional 8-bit style, keyboard
  play and screen-reader labels.
- Experimental 3D tower view and peer-to-peer multiplayer (Tower and Ground).
- The version is shown in the menu, and multiplayer warns when host and guest run different versions.

### Fixed after independent playtest and code review
- A typed callsign that is not on frequency no longer goes to the selected aircraft.
- Fog thickening below 600 m now triggers a new report and low visibility procedures (San Diego marine layer).
- FAA: a landing clearance while a departure is still taxiing onto the runway for line up and wait is
  penalised (3-9-4 ¶3.a.1), not only once it has stopped.
- ICAO: "heavy" / "super" only in the initial call (SERA.14090); FAA keeps it in every transmission (2-4-14).
- "Line up and wait, caution wake turbulence behind ..." is no longer read as a conditional line-up.
- Readback errors no longer change the traffic that follows (their own random stream).
- A departure taxi clearance naming the wrong runway gets "say again the runway".
- Multiplayer guests and replays no longer keep stale aircraft state.
