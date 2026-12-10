import { afterEach, describe, expect, it, vi } from 'vitest';
import { customRelayError, hasTurn, relayForcedByUrl, iceConfig, loadCustomRelay, parseIceServers, STUN, saveCustomRelay } from '../src/net/ice';
// @ts-expect-error plain JavaScript Worker, pasted into Cloudflare as is
import worker from '../relay/worker.js';

// Cloudflare's generate-ice-servers answer (developers.cloudflare.com/realtime/turn/generate-credentials).
const CF = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
    {
      urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:5349?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'],
      username: 'u1',
      credential: 'p1',
    },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('relay ICE servers', () => {
  it('keeps STUN and TURN entries and drops port 53, which browsers block', () => {
    const s = parseIceServers(CF);
    expect(s).toHaveLength(2);
    expect(s[0].urls).toEqual(['stun:stun.cloudflare.com:3478']);
    expect(s[1].urls).not.toContain('turn:turn.cloudflare.com:53?transport=udp');
    expect(s[1]).toMatchObject({ username: 'u1', credential: 'p1' });
    expect(hasTurn(s)).toBe(true);
  });

  it('accepts a single object, and rejects TURN without credentials or junk', () => {
    expect(parseIceServers({ iceServers: { urls: 'turn:a:3478', username: 'x', credential: 'y' } })).toHaveLength(1);
    expect(parseIceServers({ iceServers: [{ urls: 'turn:a:3478' }] })).toEqual([]);
    expect(parseIceServers({ iceServers: [{ urls: 'http://evil' }, null, 3] })).toEqual([]);
    expect(parseIceServers(null)).toEqual([]);
  });

  it('adds fresh relay credentials to STUN when the Worker answers', async () => {
    const fetchFn = vi.fn(async () => json(CF));
    const cfg = await iceConfig({ url: 'https://relay.test/', fetchFn, custom: null });
    expect(cfg.relay).toBe('game');
    expect(cfg.note).toBeUndefined();
    expect(cfg.servers[0]).toEqual(STUN[0]);
    expect(hasTurn(cfg.servers)).toBe(true);
    // Only the TURN entry is taken from the answer: STUN is already in the list.
    expect(cfg.servers).toHaveLength(2);
  });

  it('falls back to a direct-only connection when the Worker fails or is slow', async () => {
    const down = await iceConfig({ url: 'https://relay.test/', fetchFn: async () => json({}, 502), custom: null });
    expect(down.relay).toBe('none');
    expect(down.servers).toEqual(STUN);
    expect(down.note).toMatch(/HTTP 502/);
    const slow = await iceConfig({
      url: 'https://relay.test/',
      timeoutMs: 20,
      custom: null,
      fetchFn: (_u, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    });
    expect(slow.relay).toBe('none');
    expect(slow.note).toMatch(/timed out/);
    const none = await iceConfig({ url: '', custom: null });
    expect(none.note).toMatch(/No relay/);
  });

  it("uses the player's own relay, and checks what they typed", async () => {
    const custom = { urls: 'turn:me.example:3478, turns:me.example:5349', username: 'a', credential: 'b' };
    expect(customRelayError(custom)).toBeNull();
    expect(customRelayError({ ...custom, urls: 'stun:x' })).toMatch(/not a TURN address/);
    expect(customRelayError({ ...custom, credential: '' })).toMatch(/password/);
    const cfg = await iceConfig({ url: '', custom });
    expect(cfg.relay).toBe('custom');
    expect(cfg.servers[1]).toEqual({ urls: ['turn:me.example:3478', 'turns:me.example:5349'], username: 'a', credential: 'b' });
  });

  it('?relay=force makes a side use only the relay, and only when there is one', async () => {
    expect(relayForcedByUrl('?relay=force')).toBe(true);
    expect(relayForcedByUrl('?x=1')).toBe(false);
    const on = await iceConfig({ url: 'https://relay.test/', fetchFn: async () => json(CF), custom: null, forceRelay: true });
    expect(on.forceRelay).toBe(true);
    expect(on.note).toMatch(/Relay-only test mode/);
    const off = await iceConfig({ url: '', custom: null, forceRelay: true });
    expect(off.forceRelay).toBe(false);
    expect(off.note).toMatch(/test mode is off/);
    expect((await iceConfig({ url: 'https://relay.test/', fetchFn: async () => json(CF), custom: null, forceRelay: false })).forceRelay).toBe(false);
  });

  it('saves the own relay in browser storage', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const r = { urls: 'turn:me.example:3478', username: 'a', credential: 'b' };
    saveCustomRelay(r, storage);
    expect(loadCustomRelay(storage)).toEqual(r);
    saveCustomRelay(null, storage);
    expect(loadCustomRelay(storage)).toBeNull();
    m.set('atc.customRelay', '{broken');
    expect(loadCustomRelay(storage)).toBeNull();
  });
});

describe('relay Worker', () => {
  const env = { TURN_KEY_ID: 'kid', TURN_KEY_API_TOKEN: 'secret' };
  const req = (origin: string, method = 'GET') => new Request('https://w.test/', { method, headers: { Origin: origin } });
  afterEach(() => vi.unstubAllGlobals());

  it('asks Cloudflare for short-lived credentials with the secret key, for the game site only', async () => {
    const upstream = vi.fn(async (_url: string, _init: RequestInit) => json(CF, 201));
    vi.stubGlobal('fetch', upstream);
    const res = await worker.fetch(req('https://sheltoncyril.github.io'), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://sheltoncyril.github.io');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(parseIceServers(await res.json())).toHaveLength(2);
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    const ttl = JSON.parse(init.body as string).ttl;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(48 * 3600);
  });

  it('refuses other sites, other methods and a missing key, without calling Cloudflare', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await worker.fetch(req('https://other.example'), env)).status).toBe(403);
    expect((await worker.fetch(req('https://sheltoncyril.github.io', 'POST'), env)).status).toBe(405);
    expect((await worker.fetch(req('https://sheltoncyril.github.io'), {})).status).toBe(503);
    expect((await worker.fetch(req('http://localhost:4173', 'OPTIONS'), env)).status).toBe(204);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('rate limits each IP address before calling Cloudflare', async () => {
    const upstream = vi.fn(async () => json(CF, 201));
    vi.stubGlobal('fetch', upstream);
    const seen: string[] = [];
    let left = 1;
    const RATE_LIMITER = { limit: async ({ key }: { key: string }) => {
        seen.push(key);
        return { success: left-- > 0 };
      },
    };
    const r = () => new Request('https://w.test/', { headers: { Origin: 'https://sheltoncyril.github.io', 'CF-Connecting-IP': '203.0.113.7' } });
    expect((await worker.fetch(r(), { ...env, RATE_LIMITER })).status).toBe(200);
    const second = await worker.fetch(r(), { ...env, RATE_LIMITER });
    expect(second.status).toBe(429);
    expect(second.headers.get('Retry-After')).toBe('60');
    expect(seen).toEqual(['203.0.113.7', '203.0.113.7']);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("answers the game's own domain and the old GitHub Pages address, not lookalikes", async () => {
    vi.stubGlobal('fetch', async () => json(CF, 201));
    for (const o of ['https://twr.h0ld.me', 'https://sheltoncyril.github.io']) {
      const res = await worker.fetch(req(o), env);
      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(o);
    }
    for (const o of ['https://twr.h0ld.me.evil.example', 'http://twr.h0ld.me', 'https://evil.h0ld.me', 'null', '']) {
      expect((await worker.fetch(req(o), env)).status).toBe(403);
    }
  });

  it('reports an upstream failure as 502', async () => {
    vi.stubGlobal('fetch', async () => json({ error: 'bad key' }, 401));
    expect((await worker.fetch(req('https://sheltoncyril.github.io'), env)).status).toBe(502);
  });
});
