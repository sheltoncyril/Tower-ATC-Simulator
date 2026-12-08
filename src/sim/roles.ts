import type { Aircraft, CommandKind, Game } from './game';

/**
 * Controller positions. Solo play does everything. In multiplayer the work is split as at a real
 * airport: Ground owns the aprons and taxiways (taxi, hold position, continue taxi) and Tower owns
 * the runways (landing and takeoff clearances, line up, go-arounds, cancelling takeoffs and every
 * runway crossing). JO 7110.65 3-1-3 / 3-7-2: only the local (tower) controller may authorise use
 * of an active runway, including crossings.
 */
export type Role = 'solo' | 'tower' | 'ground';

const TOWER: readonly CommandKind[] = ['clearLand', 'goAround', 'cross', 'lineUp', 'clearTakeoff', 'cancelTakeoff', 'correctReadback'];
const GROUND: readonly CommandKind[] = ['taxi', 'holdPosition', 'continueTaxi', 'correctReadback'];

export const ROLE_NAMES: Record<Role, string> = { solo: 'Tower and Ground', tower: 'Tower', ground: 'Ground' };

export function roleCan(role: Role, kind: CommandKind): boolean {
  if (role === 'solo') return true;
  return (role === 'tower' ? TOWER : GROUND).includes(kind);
}

/** Which position is working the aircraft right now (whose frequency it is on). */
export function positionFor(game: Game, ac: Aircraft): 'tower' | 'ground' {
  if (game.isAirborne(ac)) return 'tower';
  switch (ac.phase) {
    case 'landing':
    case 'lineup':
    case 'lined':
    case 'takeoff':
    case 'stopped':
      return 'tower';
    case 'holding':
      return ac.waitReason === 'holdingPoint' ? 'tower' : 'ground';
    case 'taxi':
      return ac.waitingCross ? 'tower' : 'ground';
    default:
      return 'ground';
  }
}
