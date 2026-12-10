import type { Aircraft, Game } from '../src/sim/game';

/**
 * A simple, conservative controller used to check that every level can be completed safely.
 * It is not optimal: it only exists for automated tests.
 */
export function botTick(g: Game): void {
  const conflicts = (a: string, b: string) => (g as any).runwaysConflict(a, b) as boolean;
  const finals = g.aircraft.filter((a) => a.phase === 'final');
  const runwayBusy = (rid: string, self?: Aircraft) =>
    !!g.runwayBlocker(rid, self) ||
    g.aircraft.some(
      (o) =>
        o !== self &&
        conflicts(o.runwayId, rid) &&
        (o.phase === 'takeoff' || o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'landing' || o.phase === 'stopped' || (o.phase === 'holding' && o.waitReason === 'runway')),
    ) ||
    g.aircraft.some((o) => o !== self && o.phase === 'taxi' && [...o.crossCleared].some((r) => conflicts(r, rid)));
  const arrivalSoon = (rid: string, within: number) =>
    finals.some((f) => conflicts(f.runwayId, rid) && f.finalDist < within);

  // Airport operations waiting to inspect a runway: let the vehicle on as soon as nothing is using it.
  if (g.opsAvailable().includes('opsEnter') && g.inspectionRunwayFree()) g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
  for (const ac of g.aircraft) {
    const cmds = g.available(ac);
    const cs = ac.callsign;
    // A rejected takeoff asking for fire services: crash alarm at once.
    if (cmds.includes('alertFire')) g.issue({ callsign: cs, kind: 'alertFire' });
    // A careful controller listens to every readback.
    if (ac.readbackError && cmds.includes('correctReadback')) g.issue({ callsign: cs, kind: 'correctReadback' });
    // A runway closed for inspection: send close-in uncleared arrivals around, clear nothing onto it.
    const closed = g.runwayClosed(ac.runwayId);
    if (closed && ac.phase === 'final' && !ac.landingCleared && ac.finalDist < 3000 && cmds.includes('goAround')) g.issue({ callsign: cs, kind: 'goAround' });
    // An emergency crew asking for another runway gets it (14 CFR 91.3) while it can still turn onto it.
    if (ac.requestRunway && ac.requestRunway !== ac.runway.name && g.canSwitchRunway(ac) && g.runwayUsable(ac, ac.requestRunway)) {
      g.issue({ callsign: cs, kind: 'continueApproach', runway: ac.requestRunway });
    }
    if (!closed && cmds.includes('clearLand') && ac.finalDist < 4000) g.issue({ callsign: cs, kind: 'clearLand' });
    // Runway still occupied on short final: send it around (in low visibility the crew would not see it).
    if (ac.phase === 'final' && ac.landingCleared && ac.finalDist < 300 && ac.finalDist > 120) {
      const b = g.runwayBlocker(ac.runwayId, ac);
      if (b && !(g as any).faaLandedAhead(ac, b)) g.issue({ callsign: cs, kind: 'goAround' });
    }
    // Head-on on a taxiway (taxi.ts): tell this one to give way (ICAO) / pass behind (FAA). If it
    // cannot (already on the taxiway), the other aircraft gets the instruction on its own turn.
    if (ac.phase === 'taxi' && ac.headOn != null) {
      const traffic = g.aircraft.find((o) => o.id === ac.headOn);
      const seq = cmds.find((k) => k === 'giveWay' || k === 'behind');
      const done = !!seq && !!traffic && g.issue({ callsign: cs, kind: seq, traffic: traffic.callsign }).ok;
      if (!done && traffic?.phase !== 'taxi') g.issue({ callsign: cs, kind: g.icao ? 'taxi' : 'continueTaxi' });
      continue;
    }
    // After a runway change: a crew that cannot take the old runway's tailwind is re-taxied to the new one.
    if (ac.kind === 'departure' && ac.requestRunway && ac.requestRunway !== ac.runway.name && g.canReTaxi(ac) && ac.speed < 0.5) {
      g.issue({ callsign: cs, kind: 'taxi', runway: ac.requestRunway });
      continue;
    }
    // Pushback (pushback.ts): only once no taxiing aircraft will pass behind the stand.
    if (cmds.includes('pushback') && !g.pushCrossingTraffic(ac)) g.issue({ callsign: cs, kind: 'pushback' });
    // An aircraft pushing back (or pushed, starting engines) on the route ahead: give way to it.
    if (ac.phase === 'taxi' && !ac.sequence && ac.headOn == null) {
      const t = g.suggestions(ac).traffic;
      const o = t ? g.byCallsign(t) : undefined;
      const seq = cmds.find((k) => k === 'giveWay' || k === 'behind');
      if (o?.push && o.phase === 'holding' && o.push.state !== 'request' && seq) g.issue({ callsign: cs, kind: seq, traffic: o.callsign });
    }
    if (cmds.includes('taxi') && ac.phase !== 'taxi' && ac.waitReason !== 'holdingPoint') g.issue({ callsign: cs, kind: 'taxi' });
    if (ac.phase === 'taxi' && ac.waitingCross && cmds.includes('cross')) {
      if (!g.runwayClosed(ac.waitingCross) && !runwayBusy(ac.waitingCross, ac) && !arrivalSoon(ac.waitingCross, 3500)) g.issue({ callsign: cs, kind: 'cross' });
    }
    if ((ac.phase === 'holding' && ac.waitReason === 'holdingPoint') || (ac.phase === 'lined' && cmds.includes('clearTakeoff'))) {
      const wakeOk = g.wakeWait(ac).seconds === 0;
      const airborneAhead = g.aircraft.some((o) => o.phase === 'climb' && o.runwayId === ac.runwayId && o.alt < 250);
      if (!g.runwayClosed(ac.runwayId, ac) && (ac.phase === 'lined' || !runwayBusy(ac.runwayId, ac)) && !arrivalSoon(ac.runwayId, 5500) && wakeOk && !airborneAhead && !g.weatherOnDeparture(ac)) {
        g.issue({ callsign: cs, kind: 'clearTakeoff' });
      }
    }
  }
}

export function botPlay(g: Game, maxSeconds = 4 * 3600): void {
  let next = 0;
  while (!g.over && !g.won && g.t < maxSeconds) {
    if (g.t >= next) {
      botTick(g);
      next = g.t + 1;
    }
    g.step(0.1);
  }
}
