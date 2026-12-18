# Runway, separation, clearance and phraseology rules (primary-source reference)

This file states the rules the simulator must follow, quoted from the primary sources, and turns each
one into a testable "simulator rule". It was written on 2026-12-08. Quotes are short extracts. The
full paragraph is at the URL given. Anything I could not check against a primary source is marked
**UNVERIFIED**. Do not build it as a hard rule until someone checks it.

## Sources and editions

| Short name | Document | Where read |
| --- | --- | --- |
| **7110.65** | FAA JO 7110.65BB *Air Traffic Control*, as shown on the FAA HTML edition (page dated 2026; pointsixtyfive.com mirror says Change 3, effective 9 Jul 2026) | [§3-1](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_1.html), [§3-7](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_7.html), [§3-8](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_8.html), [§3-9](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_9.html), [§3-10](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_10.html), [§2-4](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_4.html) |
| **AIM** | FAA Aeronautical Information Manual ch. 4 §3 (pilot side) | [AIM 4-3](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap4_section_3.html) |
| **N 7210.979** | FAA Notice JO 7210.979 *LUAW Operations Watch Supervision Requirement*. Amends JO 7210.3 10-3-8. Effective 24 Nov 2026, cancels 9 Jun 2027 | [PDF](https://www.faa.gov/documentLibrary/media/Notice/2026-10-09_NOTICE_7210.979_10-3-8_LUAW_Operations_FINALv2.pdf) |
| **Doc 4444** | ICAO PANS-ATM, 16th edition (10/11/16). Read from an online copy because icao.int is not reachable from here. Later amendments not checked except where noted | [ch. 4–5](https://anyflip.com/hfqv/ghsb/basic/51-100), [ch. 5–7](https://anyflip.com/hfqv/ghsb/basic/101-150), [ch. 7](https://anyflip.com/hfqv/ghsb/basic/151-200), [ch. 12](https://anyflip.com/hfqv/ghsb/basic/251-300) |
| **SERA** | Reg. (EU) 923/2012 as retained in UK law (UK SERA), SERA.8015; SERA.3210 (right-of-way, read 2026-12-08) | [SERA.8015](https://regulatorylibrary.caa.co.uk/923-2012/Content/Regs/01900_SERA8015_Air_traffic_control_clearances.htm), [SERA.3210](https://regulatorylibrary.caa.co.uk/923-2012/Content/Regs/00850_SERA3210_Right-of-way.htm) |
| **SERA App 1** | UK AMC1 SERA.14001 Appendix 1 (phraseology; same text as Doc 4444 ch. 12) | [App 1](https://regulatorylibrary.caa.co.uk/923-2012/Content/SERA%20AMC%20GM/Appendix%201%20to%20AMC1%20SERA%2014001.htm) |
| **CAP 493** | UK CAA MATS Part 1, Edition 12 (effective 31 Oct 2025) | [PDF](https://www.caa.co.uk/media/eegmhceu/cap493-edition-12.pdf). **Only the first ~120 kB could be read** (Section 1 ch. 1–3). The table of contents puts conditional clearances in S1 Ch4 §4 and line-up / take-off / landing in S2 Ch1 §§14, 15, 19. **The text of those paragraphs is UNVERIFIED.** |

Which source applies where. US airports (KSAN, KLGA, KLAX) follow 7110.65. EGLL and EGKK follow
Doc 4444 plus UK SERA, with CAP 493 on top (UNVERIFIED where it differs). EIDW, EDDF, EDDM and LFPG
follow Doc 4444 plus EU SERA. The EU SERA.8015 and SERA.14001 text is the same as the UK text quoted
here. OMDB, VOBL and WSSS follow Doc 4444.

The 7110.65 HTML numbers its subparagraphs 1, 2, 3… where the PDF uses a, b, c… This file uses the
HTML position, for example "3-9-4 ¶3.a.2".

---

## 1. Line up and wait, including with a landed aircraft on the runway or an arrival on final

### (a) FAA

- 3-9-4 ¶1: *"The intent of LUAW is to position aircraft for an imminent departure."* The same
  paragraph says: *"Do not use conditional phrases such as "behind landing traffic" or "after the departing aircraft.""*
  It also says: *"Traffic information may be omitted when the traffic is another aircraft which has landed on or is taking off the runway"* … and is clearly visible to the holding aircraft.
- 3-9-4 ¶2 NOTE: *"An aircraft should not be in LUAW status for more than 90 seconds without additional instructions."*
- 3-9-4 ¶3.a applies to facilities **without** a safety logic system, or with it in limited configuration:
  - ¶3.a.1: *"Do not clear an aircraft for a full‐stop, touch‐and‐go, stop‐and‐go, low approach, or option on the same runway"* while an aircraft is holding in position or taxiing to LUAW, *"until the aircraft in position has exited the runway or starts takeoff roll."*
  - ¶3.a.2: *"Do not authorize an aircraft to LUAW if an aircraft has been cleared for a full‐stop, touch‐and‐go, stop‐and‐go, low approach, or option on the same runway."*
- 3-9-4 ¶3.b applies to facilities with safety logic in **full core alert** mode, *"Except when reported weather conditions are less than ceiling 800 feet or visibility less than 2 miles"*:
  - ¶3.b.1 *"May issue clearance for a full‐stop…"* to an arrival with traffic holding in position.
  - ¶3.b.2 *"May authorize an aircraft to LUAW when an aircraft has been cleared"* for a full stop and so on.
- 3-9-4 ¶4: when LUAW is authorized, inform the aircraft of the closest traffic within 6 flying miles
  that is requesting a full-stop, touch-and-go, stop-and-go, low approach or option on the same runway.
- 3-9-4 ¶5: do not authorize LUAW when the departure point is not visible from the tower, unless ASDE
  verifies the aircraft's position or the runway is used for departures only.
- 3-9-4 also restricts LUAW at intersections at night, and simultaneous LUAW on the same runway by
  day, which needs local assist/monitor staffed. Neither is modelled.
- **New from 24 Nov 2026 (N 7210.979):** *"A stand-alone watch supervision (OS/CIC) position must be staffed and must not be combined with any other position."*
  It also says: *"Local control position must not be consolidated/combined with any other non−local control position."*
  In other words, a tower where Local is combined with Ground must not use LUAW.
- Takeoff roll is a separate rule. 3-9-6 ¶2 says the departure must not begin its takeoff roll until *"A preceding landing aircraft is clear of the runway."*
- ASDE-X (and so safety logic) is installed at SAN, LGA and LAX ([FAA ASDE-X list](https://www.faa.gov/air_traffic/technology/asde-x)).
  Whether each tower runs it in **full core alert mode** is **UNVERIFIED**. That mode is what 3-9-4 ¶3.b needs.

### (b) ICAO / UK

- Doc 4444 7.6.3.1.3.2: *"Aircraft shall not be permitted to line up and hold on the approach end of a runway-in-use whenever another aircraft is effecting a landing until the landing aircraft has passed the point of intended holding."*
- Doc 4444 7.6.3.1.3.1: aircraft *"shall not be held closer to a runway-in-use than at a runway-holding position"* unless otherwise provided.
- Doc 4444 7.9.2: take-off must not start until the preceding departure has crossed the end of the
  runway or started a turn, or all preceding landing aircraft are clear of the runway. Partial quote:
  *"…departing aircraft has crossed the end of the runway-in-use…"*.
- Multiple line-up is recognised in the phraseology: SERA App 1 1.4.10 q) *"LINE UP AND WAIT RUNWAY (number), INTERSECTION (name of intersection), (essential local traffic information)"*.
- Conditional line-up behind a landing aircraft is covered in topic 4.
- UK CAP 493 S2 Ch1 §14 (Line-Up Clearance) may add UK limits, for example at night or for multiple
  line-ups. **UNVERIFIED** (the paragraph could not be read).

### (c) Phraseology

| Region | Line up | Traffic / condition |
| --- | --- | --- |
| FAA | "RUNWAY (number), LINE UP AND WAIT." / "RUNWAY (number) AT (taxiway), LINE UP AND WAIT." / "RUNWAY (number), FULL-LENGTH, LINE UP AND WAIT." (3-9-4) | Traffic is given as a separate statement, e.g. "Traffic a Boeing Seven Thirty Seven, six mile final." No conditional wording is allowed. |
| ICAO/UK | "LINE UP [AND WAIT]" / "LINE UP RUNWAY (number)" / "LINE UP. BE READY FOR IMMEDIATE DEPARTURE" (Doc 4444 12.3.4.10 f–h; SERA App 1 1.4.10 f–h) | "(condition) LINE UP (brief reiteration of the condition)" (1.4.10 i) |

### (d) Simulator rule

- **L1 (all regions).** A departure must not start its take-off roll while any other aircraft is on
  the runway (strip) or a preceding departure has not passed the runway end (or, FAA, the distance
  rules in topic 3 are met). Breaking this is a runway incursion. This rule is the same everywhere and
  is the real safety backstop.
- **L2 (ICAO).** "Line up" is an **error** if it is issued, or the aircraft enters the runway, while
  an aircraft landing on the same runway has crossed the threshold and has not yet passed the
  departure's lining-up point. The lining-up point is the along-runway position of the holding point
  or intersection used. Lining up behind a landing aircraft **after** it has passed that point is
  **legal**, even while it is still rolling at speed.
- **L3 (FAA, no safety-logic credit; the default until full core alert is verified per airport).**
  "Line up and wait" is an **error** while another aircraft on final holds a landing clearance (or
  option / touch-and-go / low approach) for the same runway (¶3.a.2). A landing clearance is an
  **error** while an aircraft is lining up or lined up on that runway and has not started its roll
  (¶3.a.1).
  - With a landed aircraft still rolling out ahead: the text of ¶3.a.2 does not say when a landed
    aircraft stops being "cleared for a full-stop". ¶1 expressly expects LUAW with "another aircraft
    which has landed on … the runway" as traffic. Simulator rule: LUAW behind a landed aircraft is
    legal once it has passed the departure's lining-up point **and** no other aircraft holds a
    landing clearance for that runway. Mark this reading as an interpretation.
- **L4 (FAA, safety logic full core alert, if enabled per airport).** L3 does not apply when the
  reported ceiling is ≥ 800 ft and visibility ≥ 2 SM (¶3.b).
- **L5 (FAA).** Conditional wording ("behind…", "after…") is not available in FAA mode.
- **L6.** After 90 s in position with no further instruction, the pilot queries (FAA NOTE; a
  "should", so a penalty is optional).
- **L7 (FAA).** When LUAW is issued, the closest traffic within 6 flying miles for that runway must
  be issued as traffic (¶4). Either automate it in the phrase or score its absence.
- **L8 (FAA, optional realism flag).** From 24 Nov 2026, LUAW is not authorized when Local is
  combined with Ground (N 7210.979). This applies to solo mode at US airports. Suggest an
  "N 7210.979" difficulty toggle instead of a hard ban, because it is a staffing rule.

### (e) Code today: **Mostly** (game.ts `lineUpConflict`, tests/runway-rules.test.ts)

- L2 (ICAO 7.6.3.1.3.2): `lineUpLanding` (−80) only while a landing aircraft has not yet passed the
  line-up point (+60 m). Lining up behind one that has passed is legal, even while it still rolls.
- L3 (FAA ¶3.a.2): `lineUpLanding` when another aircraft holds a landing clearance for that runway.
  ¶3.a.1 is checked by `clearedWithLuaw`.
- `checkSafety` only counts an aircraft **ahead** on the runway as an incursion, so the departure
  lined up behind a passed lander is no longer a game over.
- L5 (no FAA conditional wording) is enforced (topic 4). LUAW > 90 s is penalised with an arrival
  inside 3 NM. Still missing: L7 (traffic advisory with LUAW) and L8 (N 7210.979 flag).

### Direct answer: "Is it wrong to line up when a landing aircraft is already on the ground?"

- **ICAO, UK, EU, India, Singapore, UAE:** not wrong once the landing aircraft *has passed the point
  of intended holding* (Doc 4444 7.6.3.1.3.2). It **is** wrong to line up at the approach end before
  the landing aircraft has passed that point. Lining up "behind" a landing aircraft that has not yet
  passed needs a correct conditional clearance, with both aircraft in sight (topic 4). In every case
  the take-off roll must wait until the landed aircraft is clear of the runway (7.9.2).
- **FAA:** not prohibited as such. 3-9-4 ¶1 expects it and lets traffic information be omitted if
  the landed aircraft is clearly visible. "Behind landing traffic" wording is prohibited. Without
  full-core-alert safety logic, LUAW is prohibited if **another** aircraft has been cleared to land
  on that runway (¶3.a.2). Takeoff roll must wait until the landed aircraft is clear (3-9-6 ¶2).
  Since 24 Nov 2026, LUAW at all is barred where Local is combined with Ground (N 7210.979).

---

## 2. Landing clearance with the runway occupied

### (a) FAA

- 3-10-3: separate an arriving aircraft from another aircraft using the same runway by ensuring it
  *"does not cross the landing threshold until one of the following conditions exists"*:
  - ¶1.a *"The other aircraft has landed and is clear of the runway."* Distance alternative: *"Between sunrise and sunset, if you can determine distances by reference to suitable landmarks"*, the other aircraft need only have landed, with these distances between them.
  - ¶1.b *"The other aircraft has departed and crossed the runway end."* Alternative: *"If you can determine distances by reference to suitable landmarks and the other aircraft is airborne"*, the other aircraft need only be airborne, with these distances.
  - Distances: *"When a Category I aircraft is landing behind a Category I or II- 3,000 feet."* / *"When a Category II aircraft is landing behind a Category I or II- 4,500 feet."* / *"When either is a category III aircraft- 6,000 feet."*
    Every jet in the game is Category III, so the distance is 6,000 ft (1,829 m).
- 3-10-5 ¶1: *"When issuing a clearance to land, first state the runway number followed by the landing clearance."*
  Phraseology: "RUNWAY (number) CLEARED TO LAND."
  3-10-5 also covers LUAW: inform the closest arrival when traffic is in LUAW. Example: *"Delta One, Runway One‐Eight, cleared to land. Traffic holding in position."*
- 3-10-6 ¶1: *"Landing clearance to succeeding aircraft in a landing sequence need not be withheld if you observe the positions"* of the aircraft and determine that prescribed runway separation will exist when the aircraft crosses the landing threshold.
  The same paragraph says: *"Issue traffic information to the succeeding aircraft if a preceding arrival has not been previously reported."*
  3-10-6 ¶2: *"Anticipating separation must not be applied when conducting LUAW operations, except as authorized in subparagraph"* (the 3-9-4 ¶3.b safety-logic exception).
  Example: *"…cleared to land. Traffic will depart prior to your arrival."*
- 3-10-1: "CONTINUE" phraseology. NOTE: *"Additional information should normally be issued with instructions to continue."*

### (b) ICAO / UK

- Doc 4444 7.10.1: a landing aircraft will not normally be permitted to cross the runway threshold
  on its final approach until the preceding departing aircraft has crossed the end of the
  runway-in-use or started a turn, or all preceding landing aircraft are clear of the runway.
- Doc 4444 7.10.2 (Clearance to land) is summarised here, with one verbatim fragment. A landing
  clearance may be issued when there is reasonable assurance that the 7.10.1 / 7.11 separation will
  exist when the aircraft crosses the threshold, *"provided that a clearance to land shall not be issued until a preceding landing aircraft has crossed the runway threshold"*.
  The clearance *"shall include the designator of the landing runway."*
  **So under Doc 4444 an anticipated landing clearance is allowed. "Runway must be vacated before
  clearing to land" is not an ICAO rule.**
- Doc 4444 7.11 (reduced runway separation minima, RRSM). Only where the ATS authority has
  prescribed it after a safety assessment and published it in the AIP. Daylight only, *"30 minutes after local sunrise to 30 minutes before local sunset"*.
  Conditions (7.11.6): wake minima still applied; visibility ≥ 5 km and ceiling *"not lower than 300 m (1 000 ft)"*; tailwind *"shall not exceed 5 kt"*; landmarks or surface surveillance; traffic information to the succeeding aircraft; braking not affected by contaminants.
  Minima (7.11.7) for a Category 3 leader (all jets): *"at least 2 400 m"*. Under 7.11.5, RRSM does
  not apply between a departing aircraft and a preceding landing aircraft.
- Doc 4444 12.3.4.15 d) "CONTINUE APPROACH [PREPARE FOR POSSIBLE GO AROUND]". 12.3.4.16 b) (RRSM): "(traffic information) RUNWAY (number) CLEARED TO LAND".
- UK: "LAND AFTER" is a UK-specific procedure with conditions in CAP 493 and CAP 413. **UNVERIFIED**:
  neither document's aerodrome chapter could be read. It does **not** appear in SERA App 1 or in Doc
  4444 ch. 12 as checked. Do not implement "land after" until the CAP 493 text is checked.
- Whether CAP 493 adds a UK restriction on anticipated landing clearance beyond Doc 4444 7.10.2 is
  **UNVERIFIED**.
- RRSM publication for OMDB, VOBL, WSSS, EDDF, EDDM, LFPG, EIDW, EGLL and EGKK is **UNVERIFIED**.
  Assume it is not authorized.

### (c) Phraseology

| Region | Clearance | Not yet |
| --- | --- | --- |
| FAA | "RUNWAY (number), CLEARED TO LAND." (+ "TRAFFIC HOLDING IN POSITION" / "TRAFFIC WILL DEPART PRIOR TO YOUR ARRIVAL" where applicable) | "FOLLOW (traffic)" (3-8-1). "CONTINUE" (3-10-1) with "NUMBER (n)" is done. |
| ICAO/UK | "RUNWAY (number) CLEARED TO LAND" (12.3.4.16 a) | "CONTINUE APPROACH" (12.3.4.15 d / SERA 1.4.15 d) is done. "Expect late landing clearance" is not in Doc 4444 or SERA App 1 (checked 2026-12-08), so it is not used. |

### (d) Simulator rule

- **A1 (all).** An arrival must not cross the threshold unless the runway condition below is met. If
  it is not met, the pilot goes around and the controller is penalised.
  - ICAO: every preceding landing aircraft is clear of the runway, and every preceding departure has
    passed the far end or turned (7.10.1). RRSM is off.
  - FAA: the same, **or**, between sunrise and sunset only (game clock), the preceding lander has
    landed and is ≥ 6,000 ft (1,829 m) past the threshold, or the preceding departure is airborne and
    ≥ 6,000 ft past the threshold (3-10-3, all jets Cat III). Visibility of landmarks is assumed.
- **A1a (all).** A departure that has lifted off but has not crossed the runway end or turned more
  than 15 degrees still blocks the threshold (`departureStillOverRunway`); FAA daylight: not once it
  is 6,000 ft (1,829 m) ahead. Found by the 2026-12-08 audit (previously airborne departures were
  ignored).
- **A1b (all).** A pilot-initiated go-around for traffic on the runway needs the crew to see it: the
  blocker must be within the visibility. Otherwise the aircraft lands and the runway incursion ends
  the shift. Sending the aircraft around in time is the controller's job (Doc 4444 7.10.1; FAA
  3-10-3, 3-10-5).
- **A2 (FAA).** A landing clearance may be issued at any time (anticipating, 3-10-6 ¶1). It is an
  **error** only in the LUAW cases of L3. If the runway will not be clear in time, A1 produces the
  go-around penalty.
- **A3 (ICAO).** A landing clearance may be issued with an aircraft still on the runway (anticipated,
  7.10.2). It is an **error** only if a preceding **arrival** to the same runway has not yet crossed
  the threshold.
- **A4.** When a clearance is anticipated (FAA 3-10-6) or LUAW traffic exists (3-10-5), the phrase
  should carry the traffic ("TRAFFIC WILL DEPART PRIOR TO YOUR ARRIVAL" / "TRAFFIC HOLDING IN
  POSITION"). Automate this rather than penalise it.
- **A5 (ICAO).** "Continue approach" is available and has no effect except stopping the pilot's
  "request landing clearance" reminder.

### (e) Code today: **Partly**

The go-around at the threshold (`RUNWAY_CHECK`) matches A1 for ICAO. FAA 3-10-3 daylight: an
arrival may now cross the threshold when the preceding lander is 6,000 ft (1,829 m) down the runway
between sunrise and sunset (`level.sun`, default 06:30–19:30), not at night or under ICAO.
`clearedOccupied` (−40) now follows A3 (Doc 4444 7.10.2): an anticipated ICAO landing clearance is
legal; only clearing an arrival before a preceding arrival has crossed the threshold is penalised.
The FAA LUAW check matches ¶3.a.1. The traffic wording in A4 is missing. A5 is done: "continue" /
"continue approach" (`continueApproach`) adds the number and traffic ahead (FAA 3-10-1 NOTE, 3-10-6
example) and stops the pilot's reminder; without a landing clearance the pilot still goes around.

---

## 3. Takeoff clearance and departure runway separation

### (a) FAA

- 3-9-5: *"Takeoff clearance need not be withheld until prescribed separation exists"* if there is
  reasonable assurance it will exist when the aircraft starts its takeoff roll.
- 3-9-6: *"Separate a departing aircraft from a preceding departing or arriving aircraft using the same runway"* by ensuring that it does not begin takeoff roll until:
  - ¶1 *"The other aircraft has departed and crossed the runway end or turned to avert any conflict."*
    Alternative: *"If you can determine distances by reference to suitable landmarks, the other aircraft needs only be airborne"* and the distance applies: Cat I/I 3,000 ft, Cat II 4,500 ft, *"When either is a Category III aircraft- 6,000 feet."*
  - ¶2 *"A preceding landing aircraft is clear of the runway."*
- 3-9-10 phraseology: "RUNWAY (number), CLEARED FOR TAKEOFF." / "RUNWAY (number) AT (taxiway designator) CLEARED FOR TAKEOFF." / "…INTERSECTION DEPARTURE SHORTENED, CLEARED FOR TAKEOFF." / "CROSS RUNWAY (number), RUNWAY (number) CLEARED FOR TAKEOFF." A form with wind is also listed. Whether the wind form is limited to military users, as the 3-10-5 ¶7 wind requirement is, is **UNVERIFIED**.
- Conditional takeoff: 3-9-4 ¶1 forbids conditional phrases for LUAW. No FAA phraseology for a
  conditional takeoff exists in 3-9-10.

### (b) ICAO / UK

- Doc 4444 7.9.2: no take-off until the preceding departure has crossed the runway end or started a
  turn, or all preceding landing aircraft are clear of the runway.
- 7.9.3.1: take-off clearance *"may be issued to an aircraft when there is reasonable assurance that the separation"* will exist when the aircraft starts its take-off.
- 7.9.3.4: the take-off clearance is to be issued when the aircraft is ready at or approaching the
  runway and traffic permits, and must include the runway designator (summary).
- 7.9.3.5: a clearance for immediate take-off *"may be issued to an aircraft before it enters the runway"*. The aircraft then taxis out and takes off in one continuous movement.
- Conditional take-off: the only conditional form in Doc 4444 12.3.4.10 / SERA App 1 is "(condition)
  LINE UP …". SERA.8015(ec) bans conditional phrases for movements affecting the active runway except
  with both parties seeing the traffic, and gives no take-off form. **Simulator: no conditional
  take-off clearance in any region.**
- RRSM departures (7.11.7): a Cat 3 leader needs to be airborne and ≥ 2 400 m ahead, only where
  published. Assume off.

### (c) Phraseology

| Region | Clearance | Other |
| --- | --- | --- |
| FAA | "RUNWAY (number), CLEARED FOR TAKEOFF." | intersection forms above |
| ICAO/UK | "RUNWAY (number) CLEARED FOR TAKE-OFF [REPORT AIRBORNE]" (1.4.11 a) | "(traffic information) RUNWAY (number) CLEARED FOR TAKE-OFF" (b, RRSM); "TAKE OFF IMMEDIATELY OR VACATE RUNWAY" (c); "TAKE OFF IMMEDIATELY OR HOLD SHORT OF RUNWAY" (d); "LINE UP. BE READY FOR IMMEDIATE DEPARTURE" (1.4.10 h) |

### (d) Simulator rule

- **T1.** A take-off clearance may be issued early (anticipated). The **error** is the roll starting
  while the runway is not clear: a preceding lander still in the strip, or a preceding departure not
  yet past the end or turned. FAA also allows a preceding departure that is airborne and ≥ 6,000 ft
  ahead (3-9-6 ¶1).
- **T2.** In the game, a cleared pilot starts rolling at once. That is the real pilot behaviour, so
  an early clearance is the controller's risk. Keep the game over for a roll into an occupied runway,
  because it is an actual incursion.
- **T3.** No conditional take-off.
- **T4 (ICAO, optional).** "Line up, be ready for immediate departure" and "cleared for immediate
  take-off" (shorter line-up time).

### (e) Code today: **Partly**

The roll starts immediately on clearance (T2 OK). A roll with any ground aircraft ahead in the strip
ends the game. Departure behind departure (`departureRunwaySep`, −60): ICAO 7.9.2, the leader must
have crossed the runway end; FAA 3-9-6, crossed the runway end or airborne and 6,000 ft ahead
(Category III). T3 holds: there is no conditional take-off. Immediate departure is not available.

---

## 4. Conditional clearances

### (a) FAA

- 3-9-4 ¶1: *"Do not use conditional phrases such as "behind landing traffic" or "after the departing aircraft.""*
- 3-7-2 phraseology does contain *"FOLLOW (traffic) (restrictions as necessary)"* and *"BEHIND (traffic)."* These are **taxi** sequencing words for taxiways, not runway-entry conditions.
  3-7-2 ¶4 adds that you must *"issue a runway crossing clearance in addition to the follow instructions and/or hold short instructions"*.

### (b) ICAO / UK

- SERA.8015(ec) is the same text as Doc 4444 12.2.7 (as reproduced by [SKYbrary](https://skybrary.aero/articles/conditional-clearance)):
  *"Conditional phrases, such as 'behind landing aircraft' or 'after departing aircraft', shall not be used for movements affecting the active runway(s), except when the aircraft or vehicles concerned are seen by the appropriate controller and pilot. The aircraft or vehicle causing the condition in the clearance issued shall be the first aircraft/vehicle to pass in front of the other aircraft concerned. In all cases, a conditional clearance shall be given in the following order and consist of: (1) the call sign; (2) the condition; (3) the clearance; and (4) a brief reiteration of the condition."*
- Readback: Doc 4444 4.5.7.5.1.1: *"Other clearances or instructions, including conditional clearances, shall be read back or acknowledged in a manner to clearly indicate that they have been understood and will be complied with."*
  The pilot form is SERA App 1 1.4.10 j) "(condition) LINING UP (brief reiteration of the condition)". The controller confirms with k) "[THAT IS] CORRECT (or NEGATIVE) [I SAY AGAIN]".
- Example given by SKYbrary: "SAS 941, BEHIND DC9 ON SHORT FINAL, LINE UP BEHIND."
- A conditional **crossing** ("behind … cross") follows the same SERA.8015(ec) rule, because it is a
  movement affecting the active runway. There is no separate App 1 line for it.
- CAP 493 S1 Ch4 §4 (UK conditional clearance rules) is **UNVERIFIED**.

### (c) Phraseology

ICAO/UK: "(call sign), BEHIND (the) LANDING (type) [ON SHORT FINAL], LINE UP [AND WAIT] BEHIND."
Pilot: "BEHIND THE LANDING (type), LINING UP BEHIND, (call sign)." FAA: none.

### (d) Simulator rule

- **C1 (ICAO only).** Add the command `lineUpBehind <traffic>`. It is valid only when all of these
  hold:
  - (i) the traffic is the next aircraft to pass in front of the holding point on that runway: the
    next arrival to land on that runway, with no other arrival or departure due to pass first, or a
    departure that is rolling;
  - (ii) the traffic is visible: for an arrival, within visual range by the current visibility and
    inside ~4 NM;
  - (iii) only one condition is given.
  Anything else is an **error** (penalty) and the pilot replies "unable, traffic not in sight".
- **C2.** Pilot behaviour: the pilot reads back the condition. It holds until the traffic has passed
  its holding point (lander past that point, or departure rolled past it), then lines up. It never
  lines up early.
- **C3.** In FAA mode the command is unavailable.
- **C4 (hearback).** One possible readback error is dropping the condition ("lining up"). An
  uncorrected readback error makes the pilot line up straight away, which should normally produce an
  L2 incursion.

### (e) Code today: **Yes** (src/sim/conditional.ts, tests/conditional.test.ts)

- C1: `lineUpBehind` (key Y, Tower). Offered only in ICAO, at the holding point, when traffic will pass
  in front. The traffic must be the first to pass (a departure on the runway, else a landing
  aircraft, else the nearest arrival on final) and in sight: no LVP, within the visibility, inside
  4 NM and below the cloud base. Otherwise the pilot says "unable" and `conditionalMisuse` (−60).
- C2: the pilot lines up by itself once the traffic is 60 m past the line-up point. A go-around by
  the traffic cancels the condition and the pilot keeps holding.
- C3: FAA mode does not offer it. Said anyway, the pilot queries it and it is penalised (3-9-4 ¶1).
- C4: a readback can drop the condition. "Negative" within 8 s earns the hearback; otherwise the
  pilot lines up at once and `missedReadback` applies.
- A take-off clearance replaces the condition (T3: take-off clearances are never conditional).
- C1 (i) edge cases (v0.18.1, src/sim/conditional.ts `conditionBlocked`):
  - A departure lined up and waiting **without** a take-off clearance is not "departing" traffic:
    nothing will pass in front until it is cleared, and it may never go. The option is withheld
    until it is cleared for take-off (then "behind the departing (type)").
  - One condition, one movement: while an aircraft at a holding point holds a conditional line-up,
    another aircraft at the same line-up point gets no condition, line-up or take-off clearance
    (it would jump the queue). SKYbrary *Conditional Clearance*: "only one aircraft in the vicinity
    should match the description"; CAP 413 (as quoted on PPRuNe): a conditional clearance relates
    to one movement only. (Normally the next departure queues on the taxiway anyway.)
  - C2 safety net: if the condition is met but someone is in position at the line-up point, the
    pilot holds short and reports it; the condition lapses.
  - The instruction popup (and key Y) explains why the option is missing, including in FAA mode.
- FAA note: there is no conditional line-up, but 3-9-4 does allow LUAW for more than one aircraft
  (e.g. at different intersections) under its own limits (¶6 night, ¶8 local assist); the game
  penalises two LUAW aircraft on one runway (`luawMultiple`).

---

## 5. Taxi instructions

### (a) FAA

- 3-7-1 ¶1: *"Issue by radio or directional light signals specific instructions which approve or disapprove the movement of aircraft…"*
- 3-7-2 ¶1: *"The taxi clearance/route must include the specific route to follow."*
  ¶2: *"state the departure runway followed by the specific taxi route."*
  Also: *"Do not use the word 'cleared' in conjunction with authorization for aircraft to taxi"*.
- 3-7-2 readback: *"Request a read back of runway hold short instructions when it is not received from the pilot/vehicle operator."*
  2-4-3: *"Ensure the read back of hold short instructions, whether a part of taxi instructions or a LAHSO clearance."* and *"Ensure that items read back are correct."*
  AIM 4-3-18: *"ATC is required to obtain a readback from the pilot of all runway hold short instructions."*
- AIM 4-3-18 (pilot side): a taxi clearance to the assigned takeoff runway *"does not authorize the aircraft to "enter" or "cross" the assigned departure runway at any point."*
- Phraseology (3-7-2 and 3-7-4): "RUNWAY (number), TAXI VIA (route)"; "VIA (route), HOLD SHORT OF (location)"; "HOLD POSITION."; "FOLLOW (traffic)"; "BEHIND (traffic)"; "HOLD SHORT OF/AT (runway number or specific point), (traffic or other information)."
- Expedite (3-7-2 ¶10): *"Issue instructions to expedite a taxiing aircraft or a moving vehicle"*. Phraseology "TAXI WITHOUT DELAY (traffic if necessary)" / "EXIT/PROCEED/CROSS (runway/taxiway) at (runway/taxiway) WITHOUT DELAY."
- 3-1-7: *"Determine the position of an aircraft, vehicles, personnel, or equipment before issuing taxi instructions."*
- Resuming (checked 2026-12-08 on the FAA HTML 3-7-2): the phraseology is *"TAXI/CONTINUE TAXIING/PROCEED VIA (route)"* and the example *"Taxi/continue taxiing/proceed to the hangar."* The exact words "continue taxi" do not appear; "continue taxiing" does. 3-7-2 ¶2 example: *"Runway Three-Six Left, taxi via taxiway Alpha, hold short of taxiway Charlie."* "Give way" does not appear anywhere in 3-7.

### (b) ICAO / UK

- Doc 4444 7.6.3.1.1.2: *"When a taxi clearance contains a taxi limit beyond a runway, it shall contain an explicit clearance to cross or an instruction to hold short of that runway."*
- 7.6.3.1.1.4: where standard taxi routes are not published, include *"an aircraft to follow or give way to"* where relevant.
- 4.5.7.5.1 b) (always read back): *"clearances and instructions to enter, land on, take off from, hold short of, cross, taxi and backtrack on any runway"*.
  4.5.7.5.1.1: other instructions, including taxi instructions, *"read back or acknowledged"* (SERA.8015(e)(2) says the same).
- Phraseology (12.3.4.7 / SERA App 1 1.4.7–1.4.8):
  - "TAXI TO HOLDING POINT [number] [RUNWAY (number)] [HOLD SHORT OF RUNWAY (number) (or CROSS RUNWAY (number))]"
  - "GIVE WAY TO (description and position of other aircraft)"
  - "FOLLOW (description of other aircraft or vehicle)"
  - "VACATE RUNWAY"
  - "EXPEDITE TAXI [(reason)]"
  - "HOLD POSITION"
  - "HOLD SHORT OF (position)"
  Pilot replies "HOLDING" / "HOLDING SHORT". 12.3.4.8 says ROGER or WILCO are not to be used for
  these. "CONTINUE TAXI" does not appear in the ICAO list.
  Checked 2026-12-08 in SERA App 1: 1.4.7 t) "GIVE WAY TO (description and position of other aircraft)",
  u) pilot "GIVING WAY TO (traffic)", x) "FOLLOW (description of other aircraft or vehicle)",
  aa) "EXPEDITE TAXI [(reason)]", bb) pilot "EXPEDITING"; 1.4.8 d) "HOLD SHORT OF (position)",
  f) pilot "HOLDING SHORT" (ROGER / WILCO insufficient).
- Right-of-way when taxiing, SERA.3210(d)(1) (same as ICAO Annex 2 3.2.2.7.1): *"when two aircraft are
  approaching head on, or approximately so, each shall stop or where practicable alter its course to
  the right so as to keep well clear"*; *"when two aircraft are on a converging course, the one which
  has the other on its right shall give way"*; *"an aircraft which is being overtaken by another
  aircraft shall have the right-of-way"*. The game applies these pilot rules at every airport: 7110.65
  has no surface right-of-way rule of its own (pilots there act on ATC instructions and see and avoid).

### (d) Simulator rule

- **X1.** Every taxi clearance names the route. If the route reaches or passes a runway, it contains
  either "hold short of runway X" for the **first** runway on the route, or (where allowed) "cross
  runway X". A taxi clearance never implies entering the departure runway.
- **X2.** The pilot must read back every runway hold short. A readback without it is a readback error
  the controller must catch (existing hearback mechanic).
- **X3 (ICAO).** "Hold position" is answered "holding" (1.4.8 e). The ICAO resume phrase is the taxi
  instruction itself, so the game's resume button says "continue taxiing" (3-7-2 ¶1, verified) in FAA
  mode only. ICAO re-issues "taxi to holding point … via …".
- **X4.** Add "give way to (traffic)" (ICAO) and "follow (traffic)" (both) as sequencing commands.
  The pilot stops if the named traffic is in conflict ahead and resumes once it has passed.

### (e) Code today: **Yes** (src/sim/taxi.ts, tests/taxi-instructions.test.ts)

Route plus first hold short plus readback with a dropped-hold-short trap is correct.
- **Follow vs behind / give way (v0.21.1, taxi.ts `relation`).** Both stop the aircraft short of where
  it meets the traffic until that has passed, but the words mean different things, so only the ones that
  fit are offered. "FOLLOW (traffic)" (FAA 3-7-2, SERA App 1 1.4.7 t) is for traffic going our way:
  already ahead on our route, or joining it at a junction ahead. "BEHIND (traffic)" (FAA 3-7-2) / "GIVE
  WAY TO (traffic)" (SERA App 1 1.4.7 x) is for traffic that must pass in front of us first: joining,
  crossing our route, pushing back onto it, or head-on. Traffic already ahead in trail gets only
  "follow" (there is no junction left where it passes in front); crossing or head-on traffic gets only
  behind / give way, and a typed "follow" for it is queried by the pilot (no penalty).
- **Hold short of a taxiway** inside a taxi clearance ("runway 27, taxi via B, hold short of taxiway B3";
  ICAO "taxi to holding point runway 27 via K, hold short of Z") or on its own while taxiing. The pilot
  reads it back (FAA "Hold short of taxiway B3", ICAO "Holding short of B3"), stops 30 m before the
  first edge of that taxiway, reports holding short and waits. A point not on the route, an unknown
  taxiway or one too close to stop for is refused by the pilot ("unable, B3 is not on our route"), no
  penalty. Default for the button: the next taxiway on the route (`Game.suggestions`).
- **Resume (X3).** FAA: "continue taxiing" (3-7-2 ¶1 wording; the old "continue taxi" was changed).
  ICAO: the taxi instruction is re-issued from the aircraft's position ("taxi to holding point runway 27
  via B, B1[, hold short of runway X]"); "continue taxi" is never said. A typed "continue taxi" at an
  ICAO airport is turned into the re-issued taxi instruction.
- **Follow / give way / behind (X4).** Both regions: "follow (traffic)". ICAO only: "give way to
  (traffic description and position)", read back "Giving way to …". FAA only: "continue taxiing behind
  (traffic)". A typed "give way" at an FAA airport becomes "behind" and vice versa. The pilot holds 60 m
  short of the first node ahead that the traffic still has to pass and resumes once it has passed (or
  is no longer taxiing). Default traffic for the buttons: the aircraft met head-on, else the nearest
  aircraft about to cross or join the route ahead.
- **Cancelling a sequence.** "Continue taxiing" (FAA 3-7-2 ¶1) or a re-issued taxi instruction (ICAO,
  Doc 4444 12.3.4.7) replaces the earlier instruction, so it also ends a follow / give way / behind. It is
  offered (key C, or T at ICAO airports) whenever an aircraft is stopped for one.
- **Circular waits.** A follow / give way / behind that would close a loop (A waits for B, B already waits
  for A) is queried by the pilot and not obeyed: "confirm give way to the …? We understood the … was told
  to give way to us." A pilot uncertain of a clearance must ask (14 CFR 91.123(a); SERA.8015(b)(2):
  inform ATC if a clearance is not satisfactory). Penalty: -20 (conflictingInstruction). A hold that was
  only implied by "continue taxiing" to the other aircraft is not queried: the new instruction swaps the
  order. A loop that exists anyway (an older save) is reported once ("… it appears to be holding for us,
  request instructions") and broken with the resume instruction.
- **Head-on.** Two taxiing aircraft whose routes use the same taxiway in opposite directions (within
  800 m) both stop clear of the other's path (SERA.3210(d)(1)(i) "each shall stop") and call "(Airport)
  Ground, (callsign), traffic head-on on B, (traffic), request instructions". Resolve with give way /
  behind to one (not follow: head-on traffic can't be followed) (the other then proceeds) or "continue taxiing" / re-issued taxi to one (the
  other then holds for it). An aircraft already on the shared taxiway refuses to give way ("unable, we
  are already on B …"). If both are already nose to nose the give-way is accepted and they pass (the game
  cannot reverse aircraft); this did not happen in any bot run of every level with three seeds.
- **Converging and queues.** At a junction the aircraft that has the other on its right gives way
  (SERA.3210(d)(1)(ii)). Aircraft keep 70 m behind traffic on their route ahead, round corners too.
  Before this change aircraft regularly passed through each other at corners and junctions in the bot
  runs (up to 1,000 s within 30 m per shift); after it, none.
- **Expedite.** FAA "taxi without delay" / ICAO "expedite taxi" (pilot "Without delay" / "Expediting"):
  1.3 × taxi speed until the next stop. Not offered to an aircraft stopped for an instruction.
- **Expedite overuse (added in v0.20.0).** FAA Pilot/Controller Glossary, EXPEDITE: *"Used by ATC when
  prompt compliance is required to avoid the development of an imminent situation."* Simulator rule: an
  expedite (taxi, crossing or vacating, alone or inside a clearance) is justified by traffic on final
  within 6 NM for the runway vacated or crossed, a departure lined up, rolling or waiting at that
  runway, or (taxi) an aircraft taxiing within 400 m behind on the same route, told to give way to /
  follow / pass behind it, or waiting to push for it. The first two unjustified ones in a shift only get
  a note; each one after costs **-5** (`expediteOveruse`). Neither FAA nor ICAO sets a limit: this is an
  interpretation of "prompt compliance is required", kept light on purpose.

### (f) Pushback and ramp conflicts (added 2026-12-09; src/sim/pushback.ts, src/sim/traffic.ts)

Sources, read 2026-12-09:

- UK AMC1 SERA.14001 Appendix 1 1.4.4 (push back procedures; same as Doc 4444 12.3.4.6): a) pilot
  *"[aircraft location] REQUEST PUSHBACK"*, b) *"PUSHBACK APPROVED"*, c) *"STAND BY"*, d) *"PUSHBACK AT OWN
  DISCRETION"*, e) *"EXPECT (number) MINUTES DELAY DUE (reason)"*.
- FAA: 7110.65 3-7 has no pushback wording ("push back", "pushback" and "gate" do not appear). 3-7-1
  covers movement *"on the movement area"*; gates are non-movement areas handled by ramp control.
- AIM 4-3-18 ¶2: ATC taxi instructions are *"predicated on known traffic"*, and *"it is the responsibility
  of the pilot to avoid collision with other aircraft"*; ¶2 item 2: *"Proper effective scanning for other
  aircraft, surface vehicles, or other objects should be continuously exercised"*.
- 7110.65 2-1-1: *"The primary purpose of the ATC system is to prevent a collision involving aircraft
  operating in the system."* Doc 4444 7.1.1.1: aerodrome control towers *"shall issue information and
  clearances to aircraft under their control"* to prevent collisions between b) *"aircraft operating on
  the manoeuvring area"*.

Simulator rules:

- **P1.** From Medium up, departures start nose-in at their stand and ask for pushback (ICAO
  "(stand), information X, request pushback"; US "(gate), request push back, information X"). Key **P**
  approves it: ICAO "pushback approved"; US "push back approved". The US wording is ramp-control
  wording, not 7110.65: the game has no separate ramp position, so the player approves pushes at US
  airports too (an interpretation). Not answering is the game's "stand by". Easy shifts keep taxi-out
  stands (the aircraft taxis straight out); tutorials never push.
- **P2.** After approval the tug connects (15 s), pushes the aircraft back onto its taxilane spot at
  walking pace (1.5 m/s) and swings the nose the way it will taxi; engines start there (45 s) and only
  then does the crew ask for taxi. The aircraft blocks the taxilane the whole time.
- **P3.** The push crew does not push into an aircraft taxiing past behind (closer than 90 m, or due to
  reach the spot within 250 m of its route): the push waits, and the crew says so once.
- **P4.** A taxiing aircraft that meets a push across its path stops 60 m short of it rather than
  collide (AIM 4-3-18 ¶2) and reports it. A conflict the pilots had to resolve themselves costs the
  controller **-30** (`groundConflict`, 7110.65 2-1-1 / Doc 4444 7.1.1.1 b), once per pair. No penalty when
  the aircraft was told to hold position or to give way to / pass behind the pushing aircraft
  (give way / behind may name an aircraft that is pushing; follow may not, as it crosses the route). The same penalty applies when two
  aircraft meet head-on on a taxiway and have to stop and ask (§5 e).
- **P5.** Before approving, the strip warns of traffic that will pass behind ("Request pushback at Gate
  23, DAL123 taxiing behind"). The game decides nothing: hold the push, or sequence the taxiing aircraft.
- **P6 (traffic director, not a failure).** Busy ramps are arranged on purpose, with a chance by
  difficulty (Easy 0.2, Medium 0.45, Hard 0.65, Expert 0.8; `LevelDef.groundConflicts` overrides): an
  arrival is given a gate whose route passes a departure waiting to push or on its taxilane; a new
  departure is parked at a gate on the route of an arrival taxiing in; and when an arrival starts taxiing
  in, a departure due within 2 minutes calls now. Random failures keep their real rates (unchanged).
- **P7.** A give way / follow whose traffic has come round behind on the aircraft's own taxiway lapses:
  that traffic can only pass once the aircraft moves (before, the two either waited for ever or one
  drove through the other).
- **P8 (hold a push, added in v0.8.0).** A push that is approved (tug connecting, or waiting for traffic)
  or under way can be stopped with "hold position" (key **H**; ICAO 1.4.8 e reply "HOLDING", FAA
  "holding position"): the tug stops where it is. "Pushback approved" (**P**) again resumes it; the tug is
  already connected, so the push goes on within a second. A held push still blocks its taxilane spot:
  taxiing traffic stops short of it and asks for instructions ("holding short of the Iberia Airbus 320
  stopped on its push from Stand 57, request instructions"), with no `groundConflict` penalty, because the
  controller stopped the push before the traffic got there. Resuming it while that traffic is already
  stopped is not a conflict either. Only a push still moving when the traffic has to stop is penalised (P4).
  A push resumed part-way (the aircraft already partly in the taxilane) does not wait for traffic that is
  standing still near its spot: that traffic is waiting for it, and waiting for each other would never end.
  It still waits for traffic that is moving (P3).
- **P9 (conditional push).** "Behind the (traffic) passing behind, pushback approved behind" (ICAO) /
  "behind the (traffic), push back approved" (US ramp wording), key **Y**, typed "DAL45 behind UAL12 push
  back approved". It follows the order of a conditional clearance in Doc 4444 12.2.7 / SERA.8015(ec)
  (callsign, condition, clearance, brief reiteration of the condition) and is read back in full
  (Doc 4444 4.5.7.5.1.1). The runway-only restriction of 12.2.7 is about line-up and does not apply to a
  push; at US airports this is ramp wording, as P1. The crew waits for the named aircraft however far
  away it still is, then pushes. Offered only while traffic will pass behind; a typed one naming traffic
  that will not pass behind is refused. Telling the traffic it waits for to give way to / follow / pass
  behind the pushing aircraft would have each wait for the other: that pilot queries it ("confirm give
  way to the ...? We understood the ... was told to push back after we pass"), the instruction is not
  taken and it costs **-20** (`conflictingInstruction`, as §5's circular waits; smaller than a
  see-and-avoid stop). A plain "pushback approved" (**P**) on a conditional push drops the condition, so
  such a wait can always be broken.
- **P10 (wait timer).** The strip's wait timer counts only while the crew waits for the controller:
  asking for push, push held, ready to taxi. It does not run while the tug connects, pushes, the
  engines start, or a conditional push waits for its traffic (before, it ran from the approval and
  turned red before the engines were even started).
- **P11 (hold short anywhere ahead).** "Hold short of (taxiway)" (FAA 3-7-2, ICAO / SERA App 1 1.4.8 d)
  works for any taxiway the route turns onto **or crosses** at an intersection, as long as the aircraft
  can still stop 30 m before it. The popup lists every such taxiway, nearest first; Left / Right pick one
  (Shift + Left / Right for a departure whose plain arrows pick the runway entry) and **O** sends it. The
  unnamed apron lane and NOTAM-closed taxiways are not offered.

Measured with the test bot (6 seeds of every level): a controller who holds pushes for traffic behind
and gives way to pushing aircraft meets 15 to 31 push decisions per 6 Medium-to-Expert shifts and no
`groundConflict` penalty; approving every push at once gave 7 to 37 penalties per 3 shifts. Before this
change no level produced any head-on or push conflict, because every airport is modelled with one-way
standard taxi flows. Head-on meetings still only happen on routes the player chooses.

---

## 6. Runway crossings

### (a) FAA

- 3-7-2 ¶3: *"Issue a crossing clearance to aircraft for each runway their route crosses."*
  Also: *"An aircraft must have crossed a previous runway before another runway crossing clearance may be issued."*
  Exception: *"At those airports where the taxi distance between runway centerlines is 1,300 feet or less"*, multiple runway crossings may be issued in one clearance, but only after the air traffic manager has received Service Area Director approval.
- Phraseology: "CROSS (runway) AT (runway/taxiway)" / "Cross (runway) at (runway/taxiway), hold short of (runway)".
- 3-1-3: *"Ground control must obtain approval from local control before authorizing an aircraft"* to cross or use an active runway. Ground *"must verbally specify the runway to be crossed"*.
- AIM 4-3-18: *"A clearance must be obtained prior to crossing any runway. ATC will issue an explicit clearance for all runway crossings."*

### (b) ICAO / UK

- 7.6.3.1.1.2 (above). The readback rule 4.5.7.5.1 b) covers "cross".
- 7.6.3.1.2.2: *"If the control tower is unable to determine, either visually or via an ATS surveillance system that a vacating or crossing aircraft has cleared the runway, the aircraft shall be requested to report when it has vacated the runway. The report shall be made when the entire aircraft is beyond the relevant runway-holding position."*
- Phraseology (1.4.9): "CROSS RUNWAY (number) [REPORT VACATED]"; "EXPEDITE CROSSING RUNWAY (number) TRAFFIC (aircraft type) (distance) KILOMETRES or MILES FINAL"; pilot "RUNWAY VACATED".
- Doc 4444 has no explicit "one runway at a time" rule. The UK rule is in CAP 493 (**UNVERIFIED**).

### (d) Simulator rule

- **R1.** One crossing clearance per runway. The next crossing clearance is accepted only after the
  aircraft has passed the previous runway's far holding point. No multiple crossings: the FAA
  exception needs approval, and none of the game's US airports is verified to hold it.
- **R2 (FAA).** The phrase is "cross runway X at (taxiway)[, hold short of runway Y]". Add the hold
  short of the next runway when there is one.
- **R3.** Crossing with an aircraft landing or taking off on that runway is an incursion (game over).
  Crossing while an arrival is cleared and inside ~1 NM with the crossing not done in time triggers
  the go-around (A1).
- **R4 (ICAO).** Add "expedite crossing … traffic (type) (n) miles final".

### (e) Code today: **Partly**

One clearance per runway (OK). The phrase leaves out "at (taxiway)" and the next "hold short".
Expedite crossing (R4) is done: FAA "cross runway 22 without delay" (3-7-2 ¶10) as part of the crossing
clearance or on its own while crossing; ICAO "expedite crossing runway 22, traffic (type) (n) miles
final" (1.4.9 c, traffic added when an arrival is on final to that runway). It is Tower's instruction
in split mode (3-1-3). No "report vacated" yet.

---

## 6b. Take-off clearance before the holding point

- FAA 3-9-10 ¶4: ensure *"all runways along the taxi route that lead to the departure runway are crossed before the takeoff clearance is issued"* (¶5 allows "CROSS RUNWAY (number), RUNWAY (number) CLEARED FOR TAKEOFF" where the layout leaves no room to hold between them). ¶1: turbine aircraft may be considered ready when they reach the runway.
- ICAO Doc 4444 7.9.3 (as quoted by SKYbrary, "Immediate take-off clearances"): *"a clearance for immediate takeoff may be issued to an aircraft before it enters the runway."* The full 7.9.3 text could not be read here: **UNVERIFIED** beyond that sentence.
- **Simulator rule T1.** A taxiing departure can be cleared for take-off once no runway crossing is left on its route and it is within 600 m of route from its holding point (game choice for "approaching"; neither document gives a distance). It then goes straight onto the runway. The normal separation checks apply at the roll.
- **Code: Yes** (`takeoffWhileTaxiing`, tests/takeoff-taxiing.test.ts). The ¶5 combined crossing form is not modelled.

---

## 7. Intersection departures

### (a) FAA

- 3-7-1 ¶4: *"Issue the measured distance from the intersection to the runway end rounded "down" to the nearest 50 feet"* to any pilot who requests it. Phraseology: "RUNWAY (number) AT (taxiway designator) INTERSECTION DEPARTURE (remaining length) FEET AVAILABLE."
- 3-9-10: "RUNWAY (number) AT (taxiway designator) CLEARED FOR TAKEOFF." 3-9-4: "RUNWAY (number) AT (taxiway designator), LINE UP AND WAIT."
- Wake behind heavy aircraft from an intersection (3-9-7 ¶a.3): behind Cat A, *4 min* for Cat B–I;
  behind B or D, 3 min for B–I; behind C, 3 min for E–I.

### (b) ICAO / UK

- SERA App 1 1.4.10 l)–p): "REQUEST DEPARTURE FROM RUNWAY (number), INTERSECTION (name)"; "APPROVED, TAXI TO HOLDING POINT RUNWAY (number), INTERSECTION (name)"; "ADVISE ABLE TO DEPART FROM RUNWAY (number), INTERSECTION (name)"; "TORA RUNWAY (number), FROM INTERSECTION (name), (distance) METRES".
- Wake (Doc 4444 5.8.3.2): 3 min for LIGHT or MEDIUM behind HEAVY (and LIGHT behind MEDIUM) taking
  off from *"an intermediate part of the same runway"*.

### (d) Simulator rule

- **I1.** An intersection departure is a separate clearance option naming the intersection. The
  wake interval is the intersection value: FAA 3/4 min, ICAO 3 min behind H. A J (A380) leader from
  an intermediate part is **UNVERIFIED**.
- **I2.** An ICAO intersection departure must state TORA when offered by ATC. FAA states the distance
  only on request.

- FAA 3-9-4 ¶6 (f): LUAW at an intersection between sunset and sunrise only under a facility directive on a departure-only runway (plus approval, one aircraft at a time, Form 7230-4). ¶13 (m): "When authorizing an aircraft to line up and wait at an intersection, state the runway intersection."
- FAA 3-9-7 a.3 (checked 2026-12-08): from an intersection, Cat B–I behind Cat A **4 min**; B–I behind B or D **3 min**; E–I behind C **3 min**.

### (e) Code today: **Yes**

- `entryOptions` lists the intersections ahead of the full-length holding point with the distance to
  the runway end; `toraNeeded` (game model: ground roll to rotation x 1.15) decides whether the type
  can use one, else "unable, we need full length". Rapid-exit taxiways that only lead off the runway
  are not offered (no route to them).
- Phrases: FAA "RUNWAY 27 AT B2, TAXI VIA …", "RUNWAY 27 AT B2, LINE UP AND WAIT",
  "RUNWAY 27 AT B2 … CLEARED FOR TAKEOFF"; ICAO "TAXI TO HOLDING POINT RUNWAY 27L INTERSECTION K …"
  then "TORA RUNWAY 27L, FROM INTERSECTION K, (n) METRES", "LINE UP AND WAIT RUNWAY 27L, INTERSECTION K".
- Wake: +60 s from an intersection (`departureWakeSeconds(…, intersection)`), matching 3-9-7 a.3 and
  5.8.3.2 for H/J leaders in the sim's simplified wake classes.
- FAA night LUAW at an intersection: `luawIntersectionNight` (−60), no facility directive assumed.
- Tests: tests/intersection-departures.test.ts.

---

## 8. Cancel takeoff / stop

- **FAA 3-9-11:** *"Cancel a previously issued clearance for takeoff and inform the pilot of the reason if circumstances require. Once an aircraft has started takeoff roll, cancel the takeoff clearance only for the purpose of safety."* Phraseology "CANCEL TAKEOFF CLEARANCE (reason)."
- **ICAO 12.3.4.11 / SERA App 1 1.4.11:** e) "HOLD POSITION, CANCEL TAKE-OFF I SAY AGAIN CANCEL TAKE-OFF (reasons)" → "HOLDING"; g) "STOP IMMEDIATELY [(repeat aircraft call sign) STOP IMMEDIATELY]" → "STOPPING".
- **Doc 4444 7.4.1.4.1** (runway incursion or obstruction): the controller shall *"cancel the take-off clearance for a departing aircraft;"* or *"instruct a landing aircraft to execute a go-around or missed approach;"* and *"in all cases inform the aircraft of the runway incursion or obstruction"*.
- **Simulator rule S1.** A cancel before the roll returns the aircraft to lined up with no penalty
  when there is a reason (a conflict exists). Cancelling after the roll starts is only allowed below
  a speed threshold, and is penalised if no conflict existed (FAA "only for the purpose of safety").
  **S2.** FAA phraseology should be "(call sign), cancel takeoff clearance, (reason)". "Stop
  immediately" is not in 7110.65 §3-9 as read; it is ICAO wording. Whether FAA has a "stop" phrase
  elsewhere is **UNVERIFIED**.
- **Code: Yes (v0.4.0, game.ts `stopTakeoff`, `stopReason`; tests/rejected-takeoff.test.ts).** ICAO wording is
  exact. FAA wording during the roll is now "(call sign), cancel takeoff clearance, (reason)", the reason
  being the hazard the game found (traffic on the runway, a vehicle, crossing traffic, traffic on a
  crossing runway, opposite-direction traffic inside the cutoff). The instruction is available for the
  whole roll. Past V1 (modelled as 95% of rotation speed) the crew replies "unable, continuing" (the
  captain's authority, ICAO Annex 6 4.5.1; IFALPA 09SAB009 on ATC-ordered rejects near V1). A stop with no
  hazard costs `unnecessaryStop` (−60) below 80 kt and `unnecessaryHighSpeedStop` (−150) at 80 kt or more;
  a stop for a real hazard earns `goodStop` (+25). A controller-ordered stop at 80 kt or more has the same
  consequences as any high-energy reject (§8b).

- **Incursion ahead of a rolling departure (v0.9.0, Shelton's decision).** Traffic that gets onto the runway
  (or inside its strip, not leaving it) ahead of a departure on its takeoff roll costs `runwayIncursion` (−150)
  at once, with a warning to stop the takeoff, and is no longer an instant game over. The controller can still
  stop the aircraft (Doc 4444 7.4.1.4.1 a: cancel the take-off clearance; 7110.65 3-9-11). It is a save if
  the departure stops short of the traffic. It is a serious incident (game over) if the departure reaches the
  traffic on the ground or overflies it below 200 ft, or if the traffic clears less than 300 m ahead of a
  departure still above about 40 kt (a collision narrowly avoided, ICAO severity A). Traffic clearing earlier,
  or overflown above 200 ft, ends the incursion with only the penalty. Landing aircraft are unchanged: traffic
  ahead of a landing aircraft is still an immediate serious incident (send it around before the threshold).

## 8b. Rejected takeoffs (pilot-initiated) and fire services

- **How often and how fast.** FAA *Takeoff Safety Training Aid* (1993), §2.2.1: *"one in 3,000 takeoff
  attempts ends with an RTO"*; over 75% are initiated at 80 kt or less and *"about 2% of the RTOs are
  initiated at speeds above 120 knots"*. Causes (§2.2.4): engine failures, tyre failures, warnings and
  other indications. [PDF](https://www.faa.gov/sites/faa.gov/files/takeoff_safety.pdf)
- **Fire services.** The tower alerts the rescue and fire-fighting service (ICAO Annex 11 ch. 5 alerting
  service; local airport emergency plan, 14 CFR 139.325). Response time: ICAO Annex 14 Vol I §9.2 and
  14 CFR 139.319 (i) require at most 3 minutes from the alarm (ICAO objective 2 minutes). The exact
  Annex 14 paragraph number was not re-read here (**UNVERIFIED** numbering).
- **After a high-energy stop.** Hot brakes and possible tyre deflation (fuse plugs) or failure
  (SKYbrary *Rejected Take Off*); the aircraft usually needs a check by fire services and often a tow.
  Debris or bird remains mean a runway inspection before the runway is used again.
- **Simulator rule.**
  - Every takeoff roll outside tutorials draws one chance in 3,000 (`RTO_RATE`; a level can override with
    `rejectedTakeoffChance`). The speed follows the TSTA mix: 76% at 30–79 kt, 22% at 80–120 kt, 2%
    from 120 kt to V1. Below 80 kt the cause is a configuration warning, a master caution or a bird
    strike; at 80 kt or more an engine failure, tyre burst, bird strike or engine fire warning. The
    scripted reject in emergency levels is an engine fire warning at 65% of rotation speed (about 90 kt).
  - Below 80 kt (not a fire warning): the crew runs the checklist for 30 s, then asks to taxi back to the
    holding point. A bird strike still leads to a runway inspection once it is off the runway.
  - At 80 kt or more, or a fire warning: the crew asks for fire services and approach holds new arrivals
    (`disabledOn`). The controller presses the crash alarm (key **M**, "fire services alerted" /
    "emergency equipment is on the way"); `fireLate` (−100) if not within 30 s of the request, and
    nobody comes until it is pressed. Fire services arrive 90 s after the alarm, check for 90 s, then the
    aircraft is towed back to the stand (150 s) and operations inspect the runway.
  - The game always tows after a high-energy stop; in reality a crew may taxi clear on cool enough brakes.

## 8c. Emergencies after takeoff: engine failure and bird strike, return to land

- **Declaring and acknowledging.** The crew declares MAYDAY (distress) or PAN PAN (urgency) and gives the
  nature and intentions (Doc 4444 15.1.2 / 15.1.3; 7110.65 10-1-1, 10-2-1, which lists what to obtain:
  nature, fuel, souls on board, intentions). The tower acknowledges and alerts the rescue and fire-fighting
  service (ICAO Annex 11 ch. 5; local emergency plan, 14 CFR 139.325). The aircraft gets priority (7110.65
  2-1-4) and may have any suitable runway (§ any-runway emergencies, v0.3.0).
- **Rates.** Bird strikes: FAA/USDA *Wildlife Strikes to Civil Aircraft in the United States 1990–2025*:
  47.2 strikes per 100,000 movements at Part 139 airports (2025), 34% of bird strikes during departure,
  71% below 500 ft, precautionary or emergency landings in 3% of strike reports
  ([report](https://www.faa.gov/airports/airport_safety/wildlife/wildlife-strike-report-1990-2024)). That gives
  about one departure in 3,000 with a strike. The share that returns (10%) is a **game estimate**: the 3%
  counts all reports, including carcasses found later. Engine failures: in-flight shutdown rates of
  modern turbofans run from about one per 100,000 to one per 1,000,000 engine hours; the game's one
  departure in 250,000 is a **game estimate**.
- **After the event.** Twin-engine narrow-bodies usually land overweight; wide-bodies with jettison
  systems may dump fuel first. Operations inspect the departure runway for debris or bird remains.
- **Simulator rule.**
  - At lift-off, outside tutorials, one draw each: engine failure (`ENGINE_FAILURE_RATE`, 60–400 m) and,
    if none, a bird strike (`BIRD_STRIKE_RATE`, 71% below 150 m), with 10% of strikes returning
    (`BIRD_RETURN_SHARE`). Levels can override the rates. Scripted engine failures (hard levels) are unchanged in timing.
  - Bird strike, continuing: the crew reports it and the departure runway is inspected.
  - Engine failure (MAYDAY) or bird strike returning (PAN PAN): the crew climbs on the departure route to
    3,000 ft and stays on the tower frequency until it leaves the tower's area. The controller presses
    **M** ("roger MAYDAY, fire services alerted, runway X available" / FAA "roger, emergency equipment
    will be standing by"); `fireLate` (−100) if not within 60 s, also counted while approach has it.
    The departure runway is inspected. Approach vectors it back after 3 minutes (5 for a heavy, which
    dumps fuel), compressed from 10–30 minutes. It waits while the inspection vehicle is on the landing runway.
  - Back on final: an engine failure stops on the runway for fire services as before; a bird-strike
    return lands normally and taxis in.

## 8d. Runway change on a wind shift: re-taxi, or keep the old runway with a tailwind

### (a) FAA
- JO 7110.65 3-5-1 a: assign the runway most nearly aligned with the wind when 5 kt or more; tailwind and
  crosswind take precedence over delay and capacity. 3-5-1 note: "If a pilot prefers to use a runway
  different from that specified, the pilot is expected to advise ATC", and ATC accommodates it when
  operations allow.
- 3-5-3: when authorising a runway with a tailwind component, always give wind direction and speed.
- 3-7-2: a taxi clearance names the departure runway and the route ("RUNWAY (number), TAXI VIA (route)").
  A changed runway means a new taxi clearance.

### (b) ICAO / UK
- Doc 4444 7.2 (runway in use, the pilot may ask for another), 12.3.4.7 (taxi instructions). Same flow.

### (d) Simulator rule
- Once the change is planned, crews taxiing for or waiting at the old departure runway call. Above
  `TAILWIND_LIMIT` (10 kt, the usual certified tailwind limit) every crew asks for the new runway. Within
  it, each crew decides once (`KEEP_RUNWAY_CHANCE`, 50%, a game estimate): keep the old runway, or ask for the new
  one because the takeoff performance does not work.
- Nothing moves on its own. The controller re-taxis each departure: "runway 09, taxi" (FAA) or "taxi to
  holding point runway 09" (ICAO), by click (Depart from buttons), keyboard (Shift + Left / Right picks
  the runway, T sends it) or typed. At the holding point the aircraft turns around. A taxiing aircraft takes
  the route from its next turn, and once stopped it may turn around. A re-taxi may run against the models'
  one-way taxiways, which are local flow rules (head-on conflicts are the controller's to sort out).
- A crew that cannot take the tailwind refuses line up and takeoff on the old runway, and refuses a re-taxi
  back to it. A crew that accepts may leave from the old runway before the change completes: it is still the
  runway in use, so no opposite-direction traffic exists (approach holds arrivals for the old runway, and
  departures for the new one wait until the change is complete). The emergency opposite-direction cutoff
  (section 2 and emergencies) still applies.
- The change completes once no arrival is on final for the old runway and no departure is still assigned
  to it.

### (e) Code today: **Yes** (game.ts `reTaxi`, `askCrewsAboutTailwind`, `acceptsTailwind`; tests/runway-retaxi.test.ts)

## 8e. Runway inspections: the vehicle needs the tower's clearance

Added 2026-12-10 (v0.11.0). Before this, the inspection vehicle drove onto the runway by itself once it was
free. That is not how it works: a vehicle needs a clearance for every runway.

- **FAA.** 7110.65 3-7-2 ¶5 note: *"A clearance is required for vehicles to operate on any active, inactive,
  or closed runway."* 3-7-1 b 2: *"Do not issue unconditional instructions when authorizing movement on a
  runway/taxiway for the purpose of airfield checks or other airport operations"*; example *"Airport 1,
  proceed on Runway 26R"*. 3-7-1 b 3: vehicles are told to *proceed* or *hold*, not *taxi* or *cleared*.
  3-1-3: ground control needs local control's approval for any use of an active runway; 3-1-5 a: the
  runway must be free of known vehicles before a departure starts its takeoff or an arrival crosses the
  threshold. 3-7-2 ¶10: *"EXIT/PROCEED/CROSS (runway/taxiway) ... WITHOUT DELAY"*.
  [chapter 3 section 7](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_7.html),
  [section 1](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_1.html).
  "Report clear of the runway" is the game's wording for the report request; 7110.65 gives no fixed phrase.
- **ICAO.** Moving on the manoeuvring area needs an ATC clearance and two-way radio (Doc 4444 ch. 7,
  control of persons and vehicles; the exact paragraph number was not re-read here, **UNVERIFIED**).
  Phraseology as in CASA AC 139-14 *Radiotelephony manual for ground operators* 3.7.3: vehicle *"request
  enter runway one six for inspection"*, tower *"enter runway one six, report vacated"*, vehicle *"vacated
  runway one six"*; tower *"hold short of runway ..."* and *"vacate runway"*, reply *"runway vacated"*.
- **Simulator rule** (`Game.issueOps`, `updateDisruptions`; tests/disruptions.test.ts):
  - After a bird strike or debris report the vehicle, **OPS1** ("Ops 1"), waits beside the runway and asks
    to enter. Its strip sits at the top of the bay. Nothing happens until the controller answers.
  - **X** lets it on (FAA "Ops 1, proceed on runway 27, report clear of the runway"; ICAO "Ops 1, enter
    runway 27, report vacated"). **H** holds it short. **R**, once it is on, sends it off ("exit runway 27
    without delay" / "vacate runway 27 immediately"); it reports off, keeps its progress and asks again.
  - It repeats its request after 60 s without an answer (120 s after a hold short).
  - `vehicleIncursion` (−150): letting it on while anything is on the runway, lined up, cleared to land,
    cleared for takeoff or cleared to cross. A takeoff or landing reaching it is a serious incident (game over).
  - `inspectionDelayed` (−60, once): the runway free for 45 s in all with the vehicle still waiting, or the
    vehicle kept off for over 3 minutes.
  - `clearedClosed` (−100) is unchanged: no new landing, takeoff, line-up or crossing clearances on the
    runway while the inspection is due, except a departure already lined up when it was called.
    Holding Ops 1 short (H) does not reopen the runway (v0.21.3): H is for letting traffic that is already
    committed (landing, rolling, lined up before the call) finish. A reported bird strike or debris is a
    possible hazard on the runway, and departing another aircraft over it before the check is exactly what
    led to the Concorde accident at Paris CDG in 2000 (BEA report f-sc000725a: a metal strip from the previous
    departure, no runway inspection in between). The map shows the runway red and "RWY CLOSED · OPS 1
    WAITING" from the request, and departure and final strips on it carry a "RWY CLOSED" tag.
  - Behind a departure (v0.21.3): Ops 1 may be let on, without `vehicleIncursion`, once a departure on its
    take-off roll or climb-out is more than 300 m beyond the vehicle's entry point (game threshold), the same
    idea as lining up behind departing traffic (Doc 4444 7.6.3.1.3.2). A departure ahead of the vehicle and
    going away from it is not counted against it.
  - On finishing it reports the result (bird remains removed, debris found and removed, or nothing found).
  - Partial inspections (v0.18.0): operations check where the report points, widened to the taxiway joining
    the runway on either side (or the threshold): a bird strike or engine failure on the climb-out from 40%
    of the runway in the direction of departure to its far end (rotation and lift-off); a debris report from
    a landing aircraft 30–70% of the length ("around midfield"); a stop on the runway (engine failure on
    landing, rejected takeoff) the last 1,100 m of the deceleration. Sections under 200 m become full
    length. The request and clearance name it: "request to proceed on runway 27 from B7 to B2", "proceed on
    runway 27 at B7". These spans are **game estimates**, not published figures: real inspections are scoped
    by the airport operator from the report. The whole runway stays closed while the vehicle is on it.
  - Crossing runways (v0.21.0): a runway that crosses the inspected one is closed too only if the
    inspected section reaches the intersection (within the crossing runway's half-width + 150 m); then
    approach holds its arrivals and clearances onto it count as `clearedClosed`. While the vehicle is in a
    crossing runway's strip it occupies that runway (FAA 7110.65 3-1-5 a; 3-7-2 ¶6: a vehicle cleared onto a
    runway may cross intersecting runways unless told to hold short).
  - Aircraft against the vehicle, while it is on a runway (game thresholds; ICAO Doc 9870 grades runway
    incursions A–E by how close a collision came, without fixed distances):
    - within 40 m, on the ground or below 50 ft: **Collision**, game over;
    - a takeoff or landing on the inspected runway, or a takeoff, landing, ground aircraft in the inspected
      runway's strip, or aircraft below 200 ft within 150 m of the vehicle: **Runway incursion**, game over;
    - a takeoff, landing or aircraft below 300 ft within 400 m: `vehicleCloseCall` (−150), once per aircraft.
    - The 150 m and 400 m checks count only traffic on a runway the inspection closes (the inspected one, or
      a crossing one inside the section) or over the inspected runway's strip. A parallel runway stays open,
      and its landings and takeoffs pass the vehicle at the runway spacing (LAX 25L/25R: about 210 m) as in
      normal operations, without a penalty.
  - An arrival cleared to land with the vehicle on its runway (or at an intersection on it) goes around at
    the threshold check when the crew can see the vehicle (`occupiedGoAround`, −200), as for traffic on
    the runway. In visibility too poor to see it, the crew lands and the shift ends.

## 9. Go-around

- **FAA 3-8-1:** "GO AROUND (additional instructions as necessary)". Example in 3-10-5: *"United four twenty three, go‐around, you appear to be aligned with the wrong runway."*
- **ICAO 12.3.4.18 / SERA App 1 1.4.18:** "GO AROUND" → "GOING AROUND". RRSM and runway obstruction (7.4.1.4.1) require informing the pilot of the reason.
- **Simulator rule G1.** The go-around phrase is "(call sign), go around[, (instructions)]". A reason
  is added when the cause is runway traffic ("traffic on the runway").
- **Code: Yes.** The phrases are compatible. Adding the reason is optional.

## 10. Readback and hearback

- **ICAO 4.5.7.5.1 / SERA.8015(e)(1)** (always read back):
  - a) ATC route clearances;
  - b) *"clearances and instructions to enter, land on, take off from, hold short of, cross, taxi and backtrack on any runway"*;
  - c) *"runway-in-use, altimeter settings, SSR codes, level instructions, heading and speed instructions"* and transition levels.
  4.5.7.5.1.1: others, including conditional clearances, *"read back or acknowledged"*.
  4.5.7.5.2: *"The controller shall listen to the readback to ascertain that the clearance or instruction has been correctly acknowledged by the flight crew and shall take immediate action to correct any discrepancies revealed by the readback."*
- **FAA 2-4-3:** *"Ensure that items read back are correct."* *"Ensure the read back of hold short instructions…"*. NOTE: *"Initial read back of a taxi, departure or landing clearance should include the runway assignment"*.
  The NOTE also says pilots *"may acknowledge clearances, control instructions, or other information by using "Wilco," "Roger,""* … So **FAA does not require a full readback of a landing or takeoff clearance**, only hold-short readbacks are mandatory. The runway should be included.
- **Similar call signs, FAA 2-4-15:** *"Notify each pilot concerned when communicating with aircraft having similar sounding identifications."*
- **Simulator rule RB1.** ICAO pilots read back runway clearances (land, take-off, line up, cross,
  hold short) and QNH. FAA pilots read back hold short always and the runway on other clearances.
  RB2: any readback mismatch must be correctable with "negative …" (existing), and an uncorrected one
  has its in-world consequence.
- **Code: Yes** (readbacks exist, with the hearback mechanic). The ICAO readback of QNH in taxi is not
  simulated; that is minor.

## 11. Frequency changes

- **FAA departures 3-9-3:** *"When the aircraft is about 1/2 mile beyond the runway end, instruct civil aircraft"* … to "CONTACT DEPARTURE CONTROL" if no further communication with you is needed.
- **FAA arrivals 3-10-9:** *"Instruct aircraft where to turn‐off the runway after landing, when appropriate"*. If ATC procedures need it, local control issues the taxi instructions, because *"Compliance with ATC instructions will be required before the aircraft can change to ground control."*
  AIM 4-3-21: *"Exit the runway without delay at the first available taxiway or on a taxiway as instructed by ATC."* *"Pilots must not exit the landing runway onto another runway unless authorized by ATC."* Also: *"Immediately change to ground control frequency when advised by the tower and obtain a taxi clearance."*
  The definition of clear of the runway also comes from AIM 4-3-21: *"An aircraft is considered clear of the runway when all parts of the aircraft are past the runway edge"* (the rest of the P/CG definition is **UNVERIFIED** here).
- **ICAO 12.3.4.20 / SERA App 1 1.4.20:** "CONTACT GROUND (frequency)"; "WHEN VACATED CONTACT GROUND (frequency)"; "EXPEDITE VACATING"; "TAKE (or TURN) FIRST (or SECOND, or CONVENIENT) LEFT (or RIGHT) AND CONTACT GROUND (frequency)". The ICAO timing of a departure's transfer to approach/departure is **UNVERIFIED** (set by local letters of agreement).
- **Simulator rule F1.** A departure is transferred automatically about 0.5 NM past the runway end
  (FAA), and the same is used for ICAO. F2: in split Tower/Ground multiplayer, an arrival is handed to
  Ground only after vacating, with "when vacated contact ground" (ICAO) or "contact ground" after
  exit (FAA). Taxi clearance from Tower before that is allowed (FAA 3-10-9).
- **Exits (FAA 3-10-9 a, ICAO / SERA 1.4.20 c, e).** "TURN LEFT/RIGHT (taxiway)" / "IF ABLE, TURN …";
  ICAO "TAKE (or TURN) FIRST (or SECOND, or CONVENIENT) LEFT (or RIGHT)" (SERA has no "vacate via
  (taxiway)" form, so the sim says the ordinal); "EXPEDITE VACATING". Simulator rule E1: an exit is
  optional; without one the pilot takes the first it can make (AIM 4-3-21). E2: an assigned exit the
  aircraft cannot slow down for with 1.5 x normal braking gets "unable" (no penalty); one that needs
  more than normal braking is said with "if able" (FAA). E3: exits can be assigned on final or during
  the roll to an exit still ahead that the aircraft can slow down for (3-10-9 a says not *normally*
  just before or after touchdown, so this is a judgement for the player, not penalised); "expedite
  vacating" during the roll.
- **Code: Partly.** The departure handoff is correct. Exits and expedite vacating are done
  (`exitVia`, `expedite` in the landing roll, tests/arrival-instructions.test.ts). The arrival
  "contact ground" step is not voiced.

## 12. Wake turbulence departure intervals (only what the game models)

- **FAA (CWT, 3-9-6 ¶f, same runway or parallels < 2,500 ft):** B–I behind A: 3 min; B–I behind B or
  D: 2 min; E–I behind C: 2 min. Pilot waivers: *"Do not approve pilot requests to deviate from the required intervals contained in subparagraphs f through k."* Also: *"Controllers must not initiate or suggest a waiver of the time interval."* AIM phrase: *"Hold for wake turbulence."*
- **ICAO (Doc 4444 5.8.3.1, 16th ed. text):** 2 min for LIGHT or MEDIUM behind HEAVY on the same
  runway, parallels < 760 m, and crossing runways or flight paths with the follower at or less than
  300 m below. The **SUPER (J)** values (H behind J 2 min, M behind J 3 min) come from the 2020
  amendment, which I read as reproduced in [GACA AIC 07/2020](https://aimss.sans.com.sa/assets/FileManagerFiles/AIRAC%20AIP%20AMDT%2009_25_2025_09_04/eAIC/07-2020_2020_11_05/OE-AIC-en-GB.html) (effective 5 Nov 2020). The Doc 4444 text itself is **UNVERIFIED**.
- **Simulator rule W1.** Matches `departureWakeSeconds` for full-length same-runway departures.
  Missing:
  - opposite-direction intervals (FAA 3-9-6 ¶j: 4/3 min);
  - intersection intervals (topic 7);
  - crossing-runway intervals at LGA (FAA 3-9-8 ¶4: B–I behind A 3 min, behind B 2 min).
- **Code: Yes** for same-runway full-length. **No** for crossing runways at LGA. The game has no
  intersection or opposite-direction departures.

## 13. Traffic information

- **FAA:**
  - 3-1-6 ¶1: *"Describe vehicles, equipment, or personnel on or near the movement area"*. Example: *"Traffic, United Airbus Three Twenty‐one on downwind leg to your left."*
  - 3-9-4 ¶4: closest traffic within 6 flying miles for a LUAW aircraft.
  - 3-10-5: "TRAFFIC HOLDING IN POSITION" to the closest arrival.
  - 3-10-6: traffic to the succeeding arrival.
  - 3-9-8 and 3-10-4: *"Issue traffic information to each aircraft operating on intersecting runways."*
- **ICAO:** 7.4.1.3.1: *"Information on essential local traffic shall be issued in a timely manner"*. Phraseology "TRAFFIC (information)" (1.1.7 a). Under RRSM, traffic information to the succeeding aircraft is mandatory (7.11.6 f).
- **Simulator rule TI1.** Auto-append the required traffic statement to the LUAW (FAA), the landing
  clearance with LUAW or anticipation (FAA), and intersecting-runway clearances (FAA). Do not make
  the player type it; the requirement is satisfied by the system. TI2: optional "traffic" button for
  ICAO essential local traffic, no penalty.
- **Code: No.**

## 14. Other routine tower and ground items the game lacks (ranked)

1. ~~**Intersecting-runway rules (LGA).**~~ **Done** (`intersectingConflict` in game.ts, `intersectingRunway` −80, tests in tests/runway-rules.test.ts). FAA 3-9-8: a departure may roll only when a preceding
   departure on the crossing runway *"has departed and passed the intersection or is turning to avert any conflict"*. For an arrival on the crossing runway, one of these must hold:
   - it *"Is clear of the landing runway"*;
   - it *"Has completed landing roll and acknowledged the instruction to hold short of the intersection"*;
   - it has completed landing roll and acknowledged an instruction to exit before the intersection;
   - it has completed landing roll and is observed turning at an exit point before the intersection;
   - it *"Has passed the intersection."*

   3-10-4 is the mirror rule for arrivals. Today the game only ends the game on a physical
   intersection conflict.
2. ~~**Conditional line-up (ICAO)**, topic 4.~~ Done.
3. **"Continue approach" (ICAO) / "continue" (FAA)**, topic 2.
4. **Exit instructions and "expedite vacating"**: FAA 3-10-9; ICAO 7.10.3.1. To expedite traffic, a
   landing aircraft may be asked to hold short of an intersecting runway, vacate at a specified exit,
   or expedite vacating (summary). Phraseology 1.4.20 c, e.
5. **"Take off immediately or vacate/hold short" and "line up, be ready for immediate departure"**
   (ICAO 1.4.10 h, 1.4.11 c–d).
6. **"Report vacated"** when the tower cannot see the runway, for example in LVP (Doc 4444
   7.6.3.1.2.2).
7. ~~**Follow / give way / behind on taxiways** (topic 5).~~ Done.
8. **Intersection departures** (topic 7).
9. **Runway incursion or obstruction handling**: cancel the take-off or send the arrival around, and
   *inform the aircraft* (7.4.1.4.1).
10. **Similar call sign notification** (2-4-15). Already partly modelled through "negative".
11. **"Hold for wake turbulence"** phrase when a departure calls ready inside the wake interval
    (AIM 4-3-10).
12. **Land after (UK)**. Only after CAP 493/413 are verified.

---

## Gap list

| # | Rule | Region | What to implement | Priority |
| --- | --- | --- | --- | --- |
| 1 | Doc 4444 7.6.3.1.3.2; 3-9-4 ¶1 | All | Stop ending the game when an aircraft lines up behind a landing aircraft that has **passed** its lining-up point. Penalise line-up only while a lander that has crossed the threshold is still approaching the line-up point (L2). Keep game over for entering in front of a lander or for a roll into an occupied runway. **Done.** | P1 |
| 2 | 3-9-4 ¶3.a.2 | FAA | Penalty: LUAW issued while another aircraft holds a landing clearance for that runway (L3). Add a per-airport `safetyLogicFullCore` flag (default false, UNVERIFIED) that lifts ¶3.a when weather ≥ 800 ft / 2 SM. **Done** for the penalty; the safety-logic flag is not added. | P1 |
| 3 | Doc 4444 7.10.2 | ICAO | Replace `clearedOccupied` with A3: penalty only if a preceding **arrival** has not yet crossed the threshold. An anticipated landing clearance is legal. Keep the threshold go-around (A1). **Done.** | P1 |
| 4 | 3-10-3 | FAA | Threshold check: in daylight (game clock), allow touchdown when the preceding lander is ≥ 1,829 m down the runway or the departure is airborne and ≥ 1,829 m ahead. Otherwise go around. **Done.** | P1 |
| 5 | 3-9-8 / 3-10-4 | FAA (LGA) | Intersecting-runway take-off and landing conditions, with hold-short-of-intersection acknowledgement. **Done** (roll and threshold checks; LAHSO is not modelled). | P1 |
| 6 | Doc 4444 12.2.7; SERA.8015(ec) | ICAO | Conditional "behind … line up behind" with visibility, first-to-pass and readback rules (C1–C4). **Done** (conditional.ts). | P1 |
| 7 | Doc 4444 7.9.2 | ICAO | Departure behind a departure: the leader must have crossed the runway end or started a turn (not merely lifted off). FAA: airborne and ≥ 1,829 m. **Done.** | P2 |
| 8 | 3-9-4 ¶4, 3-10-5, 3-10-6 | FAA | Auto-append traffic: LUAW "traffic (type), (n) mile final"; landing "traffic holding in position" / "traffic will depart prior to your arrival". | P2 |
| 9 | 12.3.4.15 d / 3-10-1 | Both | "Continue approach" / "continue" command. It silences the clearance reminder and has no other effect. | P2 |
| 10 | 3-7-2 ¶3 phraseology | FAA | Crossing phrase "cross runway X at (taxiway), hold short of runway Y". | P2 |
| 11 | 3-9-11 | FAA | FAA wording "cancel takeoff clearance (reason)". Penalty for cancelling a rolling aircraft with no conflict. | P2 |
| 12 | N 7210.979 | FAA | Optional realism flag: LUAW unavailable when Tower and Ground are combined (solo). Explain it in the tutorial and debrief. | P2 |
| 13 | 3-10-9; 1.4.20; 7.10.3.1 | Both | Exit instructions ("turn left next taxiway", "expedite vacating") and "when vacated contact ground" in split mode. | P2 |
| 14 | 1.4.10 h, 1.4.11 c–d | ICAO | "Line up, be ready for immediate departure"; "take off immediately or vacate/hold short". | P3 |
| 15 | 3-7-1 ¶4; 3-9-7; 1.4.10 l–p; 5.8.3.2 | Both | Intersection departures with remaining distance / TORA and 3-minute (FAA 3/4-minute) wake intervals. | P3 |
| 16 | 3-7-2; 1.4.7 t, x | Both | "Follow", "give way to", "behind" taxi sequencing. **Done** (taxi.ts), plus hold short of a taxiway, expedite, head-on and converging rules (SERA.3210(d)(1)). | P3 |
| 17 | 7.6.3.1.2.2 | ICAO | "Report vacated" in LVP. | P3 |
| 18 | 12.3.4.7 | ICAO | Remove "continue taxi" from ICAO phraseology (not in Doc 4444). Re-issue the taxi instead. **Done**; FAA now says "continue taxiing" (3-7-2 ¶1). | P3 |
| 19 | CAP 493 S1 Ch4 §4, S2 Ch1 §§14, 15, 19 | UK | Verify the UK conditional, line-up, take-off and landing paragraphs and "land after" before implementing anything UK-specific. | P3 (research) |
| 20 | 3-9-6 ¶f / 3-9-8 ¶4 | FAA | Wake intervals across crossing runways at LGA. | P3 |

## 2026-12-08 audit additions

- **LUAW, one at a time.** FAA 3-9-4 ¶8: *"Do not authorize aircraft to simultaneously line up and wait on the same runway, between sunrise and sunset,"* unless a local assist / monitor position is staffed (never, working alone); ¶6: at night *"Only one aircraft at a time"*. ICAO multiple line-up: SERA 1.4.10 q. Code: same point refused ("unable, traffic in position"); FAA second point `luawMultiple` (−60).
- **Crossings.** FAA 3-7-2 ¶7.a: not *"until the controller visually observes the departure aircraft in a turn, or the departure aircraft has passed the point where the crossing aircraft/vehicle is located, regardless of altitude."* ¶7.b: not until an arriving aircraft *"has completed landing roll"* and will exit before the crossing point. Code: `checkCrossEntry`, `crossAhead` (−80), checked when the crossing aircraft enters the runway strip; the incursion game over still applies if they meet. ICAO equivalent not modelled (UNVERIFIED).
- **Traffic wording.** FAA 3-9-4 ¶4 (closest arrival within 6 flying miles, added to LUAW) and 3-10-3 ¶2 (wake advisory for close parallels < 2,500 ft, added to the landing clearance). No penalty.
- Tests: tests/edge-cases.test.ts.
