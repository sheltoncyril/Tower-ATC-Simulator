import { afterEach, describe, expect, it, vi } from 'vitest';
import { type LinkState, PeerLink, RECOVER_MS } from '../src/net/peer';

/** A PeerLink over a stand-in connection whose state the test drives. */
function fakeLink() {
  const pc = { connectionState: 'connected', onconnectionstatechange: null as null | (() => void), close() {} };
  const dc = { readyState: 'open', onopen: null, onclose: null as null | (() => void), onmessage: null, close() {} };
  const link = new (PeerLink as unknown as new (pc: unknown, ice: unknown) => PeerLink)(pc, { servers: [], relay: 'none' });
  (link as unknown as { attach(dc: unknown): void }).attach(dc);
  const states: LinkState[] = [];
  link.onState = (s) => states.push(s);
  const to = (c: string) => {
    pc.connectionState = c;
    pc.onconnectionstatechange?.();
  };
  return { link, dc, states, to };
}

afterEach(() => vi.useRealTimers());

describe('a link that drops', () => {
  it('rides out a short drop and says when it is back', () => {
    vi.useFakeTimers();
    const { states, to } = fakeLink();
    to('disconnected');
    vi.advanceTimersByTime(RECOVER_MS - 1000);
    to('connected');
    vi.advanceTimersByTime(RECOVER_MS);
    expect(states).toEqual(['interrupted', 'open']);
  });

  it('gives up after the recovery window, once', () => {
    vi.useFakeTimers();
    const { states, to, dc } = fakeLink();
    to('disconnected');
    vi.advanceTimersByTime(RECOVER_MS + 1);
    to('failed');
    dc.onclose?.();
    expect(states).toEqual(['interrupted', 'closed']);
  });

  it('a failed connection or a closed channel is lost at once', () => {
    const a = fakeLink();
    a.to('failed');
    expect(a.states).toEqual(['closed']);
    const b = fakeLink();
    b.dc.onclose?.();
    expect(b.states).toEqual(['closed']);
  });
});
