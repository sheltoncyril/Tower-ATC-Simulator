# Realism and feature audit

This is a working audit of every feature in the game: is it useful, is it implemented correctly,
and how could it be more true to life. It is checked against primary sources where possible:

- FAA JO 7110.65 (Air Traffic Control), Chapter 3 [Section 7 (taxi)](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_7.html),
  [Section 9 (departures)](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_9.html),
  [Section 10 (arrivals)](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_10.html),
  [Section 5 (runway selection)](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_5.html)
- FAA [JO 7110.126A, Consolidated Wake Turbulence (CWT)](https://www.faa.gov/documentLibrary/media/Order/JO_7110.126A_Consolidated_Wake_Turbulence_Separation_Standard_FINAL_SIGNED_508.pdf)
- ICAO Doc 4444 (PANS-ATM) phraseology as reproduced in the UK CAA's
  [SERA AMC1 SERA.14001 Appendix 1](https://regulatorylibrary.caa.co.uk/923-2012/Content/SERA%20AMC%20GM/Appendix%201%20to%20AMC1%20SERA%2014001.htm)
- [Wake turbulence category](https://en.wikipedia.org/wiki/Wake_turbulence_category) (ICAO L/M/H/J and distance minima)

Status key: **OK** matches the source, **Fixed** was wrong and has been corrected, **Planned** is
a known gap with a plan, **Simplified** deliberately differs for gameplay.

## Phraseology

| Item | Source says | Game | Status |
| --- | --- | --- | --- |
| FAA landing clearance | "RUNWAY (number), WIND (...), CLEARED TO LAND" (3-10-5) | `runway 27, wind 270 at 10, cleared to land` | OK |
| FAA takeoff clearance | "RUNWAY (number), WIND (...). CLEARED FOR TAKEOFF" (3-9-10) | `runway 27, wind 270 at 10, cleared for takeoff` | OK |
| FAA line up and wait | "RUNWAY (number), LINE UP AND WAIT" (3-9-4) | same | OK |
| FAA cancel takeoff | "CANCEL TAKEOFF CLEARANCE (reason)"; after roll starts only for safety (3-9-11) | `hold position, cancel takeoff clearance` / `stop immediately` | OK |
| FAA taxi to runway | "RUNWAY (number), TAXI VIA (route)"; do not use "cleared" for taxi (3-7-1, 3-7-2) | `runway 27, taxi via B, B3` | OK |
| FAA crossing | a crossing clearance for each runway, one at a time; "CROSS (runway) AT (taxiway), HOLD SHORT OF (runway)" | crossing needs its own clearance per runway | OK |
| Hold short readback | ATC must get a readback; "ROGER"/"WILCO" insufficient | pilots read back hold short | OK |
| Hearback (catching wrong readbacks) | controllers must correct an incorrect readback ("NEGATIVE ..."); a dropped hold short is a classic incursion cause | pilots occasionally drop the hold short or read back the wrong landing runway; "negative" (N) within 20 s corrects it (+30); missed, the pilot crosses without clearance or sets up for the wrong runway (-120) | Done |
| Blocked transmissions | two stations keying at once block each other; the addressee asks to "say again" (ICAO "BLOCKED") | very rare (Medium 0.4%, Hard 0.7%, Expert 0.9% of routine instructions, about once every 2-5 shifts); never on go-around, stop or emergency calls; instruction must be repeated, no penalty | Done |
| Similar callsigns | a well-known hazard (EUROCONTROL call sign similarity work); controllers warn "caution, similar callsign" | ultra rare: Hard 6%, Expert 10% of shifts get an aircraft whose digits are swapped from one on frequency; at most once, it may answer the other's clearance; "negative" catches it (+30), missed it costs -120 | Done |
| Taxiway closures (NOTAM) | works-in-progress closures are routine and published by NOTAM/ATIS | 3 shifts open with a closed taxiway (KSAN B4, KLAX Y, EIDW E3); routes and exits avoid it; shown on the map and in the weather panel | Done |
| Bird strike / debris runway inspection | after a reported strike or FOD the runway is inspected by airport operations before further use | scripted once on LGA (birds off Flushing Bay) and LGW (debris); runway closes, arrivals held by approach, vehicle drives the runway; clearances onto it -100, keeping it busy over 2 min -60, using it with the vehicle on it = incursion | Done |
| Departure instructions in takeoff clearance | FAA 5-8-2: "RNAV to (fix)" only with simultaneous parallel departures; headings only when vectored | not modelled: none of the shifts run simultaneous parallel departures, so adding it would be less realistic | Not applicable |
| ICAO taxi | "TAXI TO HOLDING POINT [RUNWAY (number)] ... HOLD SHORT OF RUNWAY" | `taxi to holding point runway 27R via A, B, QNH 1013` | OK |
| ICAO cancel takeoff | "HOLD POSITION, CANCEL TAKE-OFF I SAY AGAIN CANCEL TAKE-OFF"; "STOP IMMEDIATELY (callsign) STOP IMMEDIATELY" | same | OK |
| ICAO landing with runway occupied | not cleared until runway is free; "CONTINUE APPROACH" meanwhile | landing clearance can be given at any time | Fixed: small penalty for clearing onto an occupied runway at ICAO airports |
| A380 callsign suffix | "super" (FAA CWT Category A, ICAO category J) | was "heavy" | Fixed |
| Contact departure | about 1/2 mile beyond the runway end (3-9-3) | about 5 NM from the field | Fixed: handed off shortly after passing the runway end |
| Conditional clearances (ICAO) | "(condition) LINE UP (condition)", readback with the condition (Doc 4444 12.2.7) | "behind the landing (type), line up and wait behind"; first-to-pass and in-sight checks, readback with the condition, FAA penalised (3-9-4 ¶1) | Done |
| "Continue approach" (ICAO) | used when the landing clearance must wait | not available | Planned |

## Separation and safety rules

| Item | Source says | Game | Status |
| --- | --- | --- | --- |
| Arrival behind landing/departing traffic (same runway) | arrival must not cross the threshold until the runway is clear, or the departure is airborne and 6,000 ft down the runway (Cat III) | pilot goes around at about 0.3 NM if the runway is not clear | Simplified (penalty, not game over) |
| Departure behind departure | previous departure airborne and 6,000 ft down the runway, or past the end | takeoff roll into a rolling aircraft is a runway incursion (game over); once the leader is airborne the next may roll | OK (roughly 6,000 ft at lift-off) |
| FAA anticipating separation | allowed, but never while an aircraft is in line up and wait (3-10-6) | not checked | Fixed: penalty for clearing to land with traffic lined up |
| LUAW time | no more than 90 s without further instructions (3-9-4) | pilot reminder at 75 s | Fixed: penalty at 90 s with an arrival inside 3 NM |
| Departure wake (FAA CWT) | behind Cat A (A380): 3 min; behind Cat B (B777, B787, A350, B747): 2 min, for Cat B–I followers, i.e. heavies too | 2 min for non-heavies behind any heavy | Fixed: A380 3 min, heavies wait behind heavies |
| Departure wake (ICAO) | M/L 2 min behind H; behind J: H 2 min, M 3 min | same as FAA | Fixed: region-specific table |
| Arrival wake spacing | FAA CWT: A→F 7 NM, B→F 5 NM; ICAO: J→H 5, J→M 7, H→H 4, H→M 5 NM | 2.7 NM normal, 4.6 NM behind any heavy | Fixed: per-pair table |
| Airborne separation | radar 3 NM/1,000 ft, tower visual separation inside | 1,300 m / 150 m | Simplified |
| Runway incursion | any aircraft inside the runway strip during a takeoff or landing | game over | OK (it is the event the game teaches to avoid) |

## Weather

| Item | Real world | Game | Status |
| --- | --- | --- | --- |
| Weather changes over a shift | wind shifts, fronts pass, fog forms and burns off, showers drift through | live weather: wind drift, scripted changes per shift, drifting storm cells | Done |
| METAR | coded report (ICAO Annex 3 / FAA): wind, visibility (metres / statute miles), RVR, weather, cloud, temperature, QNH / altimeter | live METAR in the corner, ICAO or FAA format, RVR in low visibility | Done |
| ATIS | a new letter on a significant change; pilots quote the letter on first contact | new letter on SPECI-type changes (Annex 3: 60° wind shift with 10 kt, 10 kt speed change, visibility/ceiling thresholds, TS/FG/RA onset, QNH); pilots quote the current letter | Done |
| Wind for clearances | tower reads the current anemometer wind | clearances use the live wind (10° steps, gusts when 10 kt above the mean); head/crosswind components shown per runway | Done |
| Thunderstorms | pilots will not depart or land through a cell; outflow gusts and windshear near cells | cells on the map and minimap; pilots refuse takeoff with a cell on the departure path and go around for a cell on final (no penalty); higher windshear risk near cells | Done |
| Wet runway | longer landing roll; dries after rain stops | rain wets the runway, dries ~15 min after; deceleration x0.8 when wet | Done |
| Low visibility procedures | entered below about 550 m RVR / 200 ft ceiling: larger arrival spacing, protect the ILS sensitive area, slower taxi | LVP below 600 m / 200 ft: 6 NM arrival spacing, penalty for a departure ahead of an arrival inside 2 NM, 60% taxi speed, fog veil on the map and in 3D | Done |
| Runway selection | most nearly into wind at 5 kt or more; tailwind and crosswind take precedence over capacity (FAA 3-5-1); ICAO: noise-preferential runways not used above 15 kt crosswind or 5 kt tailwind | Santa Ana shift: a reported tailwind above 5 kt on the landing runway plans a change; approach stops feeding the old runway, its traffic finishes, new departures taxi to the new runway and may not use it until the change completes; ATIS letter advances | Done (one shift, as rare as in reality) |

## Other features

| Feature | Useful? | Notes |
| --- | --- | --- |
| Flight strips with one-click instructions | Yes | Main way to play. Strip type field now shows the wake category (/J, /H, /M). |
| Typed and spoken phraseology | Yes, and rare in other games | Parser accepts spoken digits and telephony callsigns, ready for local Whisper. |
| Tower and Ground positions | Yes | Solo: the player does both, as at quieter towers at night. Multiplayer splits them as at busy airports: Ground taxis, Tower owns the runways including every crossing (7110.65 3-1-3, 3-7-2). |
| Score, stars and penalties | Yes | Penalties now name the rule that was broken. |
| Emergencies (medical, fuel, engine, rejected takeoff) | Yes | Priority handling follows PAN PAN / MAYDAY conventions. |
| 3D tower view | Experimental | Useful for orientation; visibility now follows the live weather. |
| Tutorial | Yes | Single runway, ten steps. |
