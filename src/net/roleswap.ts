import type { Role } from '../sim/roles';

/**
 * Swapping Tower and Ground in the middle of a shift. Either player may ask; the other must agree.
 * The host stays in charge: it alone changes the positions and tells the guest (msg `roles`), so the
 * two browsers can never disagree about who works what.
 *
 *   asker ── swapAsk ──▶ other player: Accept / Decline (unanswered after SWAP_ANSWER_MS: declined)
 *   guest ── swapAnswer ─▶ host            host ── roles ─▶ guest
 *
 * If both ask at the same moment, the two requests cross on the wire: each side takes the other's
 * ask as its yes, and the host swaps.
 */

/** How long a request waits for an answer before it counts as declined, ms. */
export const SWAP_ANSWER_MS = 30_000;

/** The other position. */
export function otherRole(r: Role): Role {
  return r === 'tower' ? 'ground' : r === 'ground' ? 'tower' : 'solo';
}

/** What to do when the partner's ask arrives. */
export type IncomingAsk = 'prompt' | 'crossed' | 'ignore';

export class RoleSwap {
  /** When this side asked (ms), while waiting for an answer. */
  private askedAt: number | null = null;
  /** When the partner's ask arrived, while this side has not answered. */
  private promptAt: number | null = null;

  get asking(): boolean {
    return this.askedAt !== null;
  }

  get prompting(): boolean {
    return this.promptAt !== null;
  }

  /** This side asks. False when a request is already open in either direction. */
  ask(now: number): boolean {
    if (this.askedAt !== null || this.promptAt !== null) return false;
    this.askedAt = now;
    return true;
  }

  /** The partner's ask arrived. */
  incoming(now: number): IncomingAsk {
    if (this.promptAt !== null) return 'ignore';
    if (this.askedAt !== null) {
      // Both asked: that is agreement.
      this.askedAt = null;
      return 'crossed';
    }
    this.promptAt = now;
    return 'prompt';
  }

  /** This side answers the partner's ask. False when there is nothing to answer (already answered or expired). */
  answer(): boolean {
    if (this.promptAt === null) return false;
    this.promptAt = null;
    return true;
  }

  /** The partner answered (or the host announced new positions): the request is settled. */
  settled(): void {
    this.askedAt = null;
  }

  /** An unanswered prompt that has waited too long: true once, when it expires (answer it as declined). */
  promptExpired(now: number): boolean {
    if (this.promptAt === null || now - this.promptAt < SWAP_ANSWER_MS) return false;
    this.promptAt = null;
    return true;
  }

  /** The link went away: forget any open request. */
  reset(): void {
    this.askedAt = null;
    this.promptAt = null;
  }
}
