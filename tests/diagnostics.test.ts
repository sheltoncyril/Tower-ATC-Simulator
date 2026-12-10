import { describe, expect, it } from 'vitest';
import { FpsMeter, bytes, candidateSummary, deployOrigin, formatReport, probeRelay, recentErrors, recordError, redact, storageRows, transportOf } from '../src/ui/diagnostics';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const CF = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478'] },
    { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'SECRET-USER', credential: 'SECRET-PASS' },
  ],
};

describe('game info diagnostics', () => {
  it('measures frame rate and ignores gaps from a hidden tab', () => {
    const m = new FpsMeter();
    expect(m.stats()).toBeNull();
    for (let i = 0; i <= 61; i++) m.tick(1000 + (i * 1000) / 60);
    m.tick(1000 + (61 * 1000) / 60 + 5000); // tab hidden for 5 s
    const s = m.stats()!;
    expect(s.fps).toBeCloseTo(60, 0);
    expect(s.worstMs).toBeLessThan(20);
    m.reset();
    expect(m.stats()).toBeNull();
  });

  it('tests the relay without keeping or showing its credentials', async () => {
    const p = await probeRelay('https://relay.test/', async () => json(CF), 1000);
    expect(p).toMatchObject({ ok: true, status: 200, turnServers: 3 });
    expect(p.transports).toEqual(['TCP/3478', 'TLS/443', 'UDP/3478']);
    expect(JSON.stringify(p)).not.toMatch(/SECRET/);
  });

  it('explains relay refusals and network failures', async () => {
    expect(await probeRelay('x', async () => new Response('no', { status: 403 }))).toMatchObject({ ok: false, status: 403, error: expect.stringMatching(/allowlist/) });
    expect(await probeRelay('x', async () => new Response('slow down', { status: 429 }))).toMatchObject({ ok: false, error: expect.stringMatching(/rate limited/) });
    expect(await probeRelay('x', async () => json({ iceServers: [] }))).toMatchObject({ ok: false, error: 'no TURN servers in the answer' });
    expect(await probeRelay('x', async () => Promise.reject(new TypeError('Failed to fetch')))).toMatchObject({ ok: false, error: 'Failed to fetch' });
    const hang: typeof fetch = (_u, init) => new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    expect(await probeRelay('x', hang, 10)).toMatchObject({ ok: false, error: 'timed out' });
  });

  it('names TURN transports', () => {
    expect(transportOf('turn:a:3478?transport=udp')).toBe('UDP/3478');
    expect(transportOf('turn:a:3478')).toBe('UDP/3478');
    expect(transportOf('turns:a:5349?transport=tcp')).toBe('TLS/5349');
  });

  it('tells where the game is served from', () => {
    const at = (hostname: string, protocol = 'https:') => deployOrigin({ hostname, protocol, origin: `${protocol}//${hostname}` });
    expect(at('twr.h0ld.me')).toMatch(/production/);
    expect(at('tower-atc.someone.workers.dev')).toMatch(/preview/);
    expect(at('sheltoncyril.github.io')).toMatch(/GitHub Pages/);
    expect(at('localhost')).toMatch(/development/);
    expect(at('', 'file:')).toMatch(/single-file/);
  });

  it('lists the game storage keys with sizes but never their values', () => {
    const data: Record<string, string> = { 'tower-atc-save': 'x'.repeat(2048), 'atc.customRelay': '{"username":"me","credential":"hunter2"}', other: 'ignored' };
    const keys = Object.keys(data);
    const store = { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => data[k] ?? null };
    const rows = storageRows(store);
    expect(rows[0]).toEqual({ label: 'Game data stored', value: expect.stringMatching(/^2 keys/) });
    expect(rows.map((r) => r.label)).toEqual(['Game data stored', 'atc.customRelay', 'tower-atc-save']);
    expect(rows.find((r) => r.label === 'tower-atc-save')!.value).toBe('2.0 KB');
    expect(JSON.stringify(rows)).not.toMatch(/hunter2/);
    expect(storageRows(undefined)[0].value).toBe('unavailable');
  });

  it('formats a plain-text report and redacts anything credential-shaped', () => {
    const text = formatReport([{ title: 'Build', rows: [{ label: 'Version', value: 'v1.0.0' }, { label: 'Commit', value: 'abc1234' }] }], new Date('2026-12-10T00:00:00Z'));
    expect(text).toContain('2026-12-10T00:00:00.000Z');
    expect(text).toContain('[Build]');
    expect(text).toMatch(/Version {2}v1\.0\.0/);
    expect(redact('{"username":"u1","credential":"p1"} password=abc token: xyz')).not.toMatch(/u1|p1|abc|xyz/);
    expect(redact('Version  v1.0.0')).toBe('Version  v1.0.0');
  });

  it('summarises candidate types and keeps the last ten errors', () => {
    expect(candidateSummary({ relay: 2, host: 3, srflx: 1 })).toBe('host 3, srflx 1, relay 2');
    expect(candidateSummary({})).toBe('none');
    expect(bytes(500)).toBe('500 B');
    expect(bytes(3 * 1024 * 1024)).toBe('3.0 MB');
    for (let i = 0; i < 12; i++) recordError(`boom ${i}`, i);
    expect(recentErrors()).toHaveLength(10);
    expect(recentErrors()[0].message).toBe('boom 2');
  });
});
