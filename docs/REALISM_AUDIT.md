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
| ICAO taxi | "TAXI TO HOLDING POINT [RUNWAY (number)] ... HOLD SHORT OF RUNWAY" | `taxi to holding point runway 27R via A, B, QNH 1013` | OK |
| ICAO cancel takeoff | "HOLD POSITION, CANCEL TAKE-OFF I SAY AGAIN CANCEL TAKE-OFF"; "STOP IMMEDIATELY (callsign) STOP IMMEDIATELY" | same | OK |
| ICAO landing with runway occupied | not cleared until runway is free; "CONTINUE APPROACH" meanwhile | landing clearance can be given at any time | Fixed: small penalty for clearing onto an occupied runway at ICAO airports |
| A380 callsign suffix | "super" (FAA CWT Category A, ICAO category J) | was "heavy" | Fixed |
| Contact departure | about 1/2 mile beyond the runway end (3-9-3) | about 5 NM from the field | Fixed: handed off shortly after passing the runway end |
| Conditional clearances (ICAO) | "(condition) LINE UP (condition)", readback with the condition | not available | Planned |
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
| Weather changes over a shift | wind shifts, showers pass, visibility drops | static for the whole shift | Planned (live weather) |
| METAR / ATIS | coded METAR; ATIS letter changes with significant changes; pilots report the letter | METAR-like summary, ATIS always "Alpha" | Planned |
| Runway selection | most nearly aligned with the wind at 5 kt or more; tailwind and crosswind take precedence over capacity (3-5-1). ICAO: noise-preferential runways not used above 15 kt crosswind or 5 kt tailwind | runway fixed per level | Planned: tailwind limits and a runway-change command |
| Low visibility procedures | below ~550 m RVR / 200 ft ceiling: protect the ILS sensitive area, larger arrival spacing | visibility only affects drawing | Planned |
| Windshear | LLWAS alerts, more go-arounds in gusts | random windshear go-around chance with gusts | OK |
| Wet runway | longer landing roll | 30% lower deceleration | OK |

## Other features

| Feature | Useful? | Notes |
| --- | --- | --- |
| Flight strips with one-click instructions | Yes | Main way to play. Strip type field now shows the wake category (/J, /H, /M). |
| Typed and spoken phraseology | Yes, and rare in other games | Parser accepts spoken digits and telephony callsigns, ready for local Whisper. |
| Combined tower and ground role | Simplification | At real busy airports Ground handles taxi; the player does both, as at quieter towers at night. |
| Score, stars and penalties | Yes | Penalties now name the rule that was broken. |
| Emergencies (medical, fuel, engine, rejected takeoff) | Yes | Priority handling follows PAN PAN / MAYDAY conventions. |
| 3D tower view | Experimental | Useful for orientation; visibility now follows the live weather. |
| Tutorial | Yes | Single runway, ten steps. |
