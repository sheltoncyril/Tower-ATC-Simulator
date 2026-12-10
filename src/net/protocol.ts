import type { Command, CommandResult, GameSnapshot } from '../sim/game';
import type { Role } from '../sim/roles';
import type { SnapDelta } from './delta';

/** Host to guest. */
export type HostMsg =
  /** `version`: the host's game version, so a guest on another release is warned (src/version.ts). */
  /** `resume`: the guest is rejoining a shift that kept running after the link was lost. */
  | { t: 'welcome'; levelId: string; role: Role; hostRole: Role; version?: string; resume?: boolean }
  /** `w`: the host's clock when sent (ms), so the guest can play snapshots back smoothly (src/net/smooth.ts). */
  | { t: 'snap'; s: GameSnapshot; w?: number }
  /** A compact snapshot: only what changed since the last one (src/net/delta.ts). */
  | { t: 'snapd'; d: SnapDelta; w: number }
  | { t: 'result'; r: CommandResult; callsign?: string }
  | { t: 'speed'; idx: number }
  /** The positions after an agreed swap (src/net/roleswap.ts): `role` is the guest's, `hostRole` the host's. */
  | { t: 'roles'; role: Role; hostRole: Role }
  | SwapMsg;

/** Either direction: asking to swap Tower and Ground, and the answer. */
export type SwapMsg = { t: 'swapAsk' } | { t: 'swapAnswer'; ok: boolean };

/** Guest to host. */
export type GuestMsg = { t: 'cmd'; cmd: Command } | { t: 'text'; text: string; selected?: string } | { t: 'hello' } | SwapMsg;

export type NetMsg = HostMsg | GuestMsg;

export function parseMsg(data: unknown): NetMsg | null {
  if (typeof data !== 'string') return null;
  try {
    const m = JSON.parse(data) as NetMsg;
    return m && typeof m === 'object' && typeof m.t === 'string' ? m : null;
  } catch {
    return null;
  }
}
