import { describe, expect, it } from 'vitest';
import { parseMsg } from '../src/net/protocol';
import { RoleSwap, SWAP_ANSWER_MS, otherRole } from '../src/net/roleswap';

describe('swapping Tower and Ground', () => {
  it('names the other position', () => {
    expect(otherRole('tower')).toBe('ground');
    expect(otherRole('ground')).toBe('tower');
    expect(otherRole('solo')).toBe('solo');
  });

  it('one request at a time, settled by the answer', () => {
    const s = new RoleSwap();
    expect(s.ask(0)).toBe(true);
    expect(s.asking).toBe(true);
    expect(s.ask(10)).toBe(false);
    s.settled();
    expect(s.asking).toBe(false);
    expect(s.ask(20)).toBe(true);
  });

  it('the partner is asked once and answers once', () => {
    const s = new RoleSwap();
    expect(s.incoming(0)).toBe('prompt');
    expect(s.prompting).toBe(true);
    // A repeated ask while the question is on screen changes nothing.
    expect(s.incoming(5)).toBe('ignore');
    // Nobody can ask back while a question is open.
    expect(s.ask(6)).toBe(false);
    expect(s.answer()).toBe(true);
    expect(s.answer()).toBe(false);
  });

  it('crossing requests count as agreement', () => {
    const s = new RoleSwap();
    s.ask(0);
    expect(s.incoming(1)).toBe('crossed');
    expect(s.asking).toBe(false);
    expect(s.prompting).toBe(false);
  });

  it('an unanswered question expires once, as a no', () => {
    const s = new RoleSwap();
    s.incoming(1000);
    expect(s.promptExpired(1000 + SWAP_ANSWER_MS - 1)).toBe(false);
    expect(s.promptExpired(1000 + SWAP_ANSWER_MS)).toBe(true);
    expect(s.promptExpired(1000 + SWAP_ANSWER_MS * 2)).toBe(false);
    // Too late to answer now.
    expect(s.answer()).toBe(false);
  });

  it('a lost link forgets open requests', () => {
    const s = new RoleSwap();
    s.ask(0);
    s.reset();
    expect(s.asking || s.prompting).toBe(false);
    expect(s.incoming(1)).toBe('prompt');
  });

  it('swap messages survive the wire', () => {
    expect(parseMsg(JSON.stringify({ t: 'swapAsk' }))).toEqual({ t: 'swapAsk' });
    expect(parseMsg(JSON.stringify({ t: 'roles', role: 'tower', hostRole: 'ground' }))).toEqual({ t: 'roles', role: 'tower', hostRole: 'ground' });
  });
});
