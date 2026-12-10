/**
 * Which servers WebRTC may use to reach the other player.
 *
 * - STUN (free, public) tells each browser its public address, so two players behind ordinary home
 *   routers connect directly.
 * - TURN is a relay for networks that block a direct path (office or school firewalls, mobile
 *   carriers, symmetric NAT on both ends). The game's relay is Cloudflare's TURN service. Its key
 *   stays inside a small Cloudflare Worker (relay/worker.js), which hands each player short-lived
 *   credentials, so nothing secret is in this public site.
 * - Players may also enter their own TURN server, kept in this browser only.
 *
 * WebRTC tries every path at once and keeps the best one that works, so the relay is only used when
 * a direct connection fails. Traffic through it is encrypted end to end (DTLS).
 */

/** The Cloudflare Worker that returns `{ iceServers }` (relay/worker.js). */
export const RELAY_URL = 'https://jetway.h0ld.me/';

export const STUN: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

const CUSTOM_KEY = 'atc.customRelay';

export interface CustomRelay {
  urls: string;
  username: string;
  credential: string;
}

export type RelaySource = 'game' | 'custom' | 'none';

export interface IceConfig {
  servers: RTCIceServer[];
  /** Which relay (if any) is in the list. */
  relay: RelaySource;
  /** Why the game relay is missing, for the status line. */
  note?: string;
  /** Use only relayed paths (testing: add ?relay=force to the address). */
  forceRelay?: boolean;
}

/** `?relay=force` in the page address makes this side connect only through the relay, to test it. */
export function relayForcedByUrl(search: string = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).get('relay') === 'force';
}

/**
 * Turn the relay's JSON into ICE servers, keeping only well-formed STUN/TURN entries. Port 53 URLs
 * are dropped: Cloudflare lists them, but browsers often block or time out on that port.
 */
export function parseIceServers(json: unknown): RTCIceServer[] {
  const raw = (json as { iceServers?: unknown })?.iceServers;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const out: RTCIceServer[] = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const entry = s as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(entry.urls) ? entry.urls : [entry.urls]).filter(
      (u): u is string => typeof u === 'string' && /^(stun|turns?):/.test(u) && !/:53(\?|$)/.test(u),
    );
    if (!urls.length) continue;
    const needsAuth = urls.some((u) => u.startsWith('turn'));
    if (needsAuth && (typeof entry.username !== 'string' || typeof entry.credential !== 'string')) continue;
    out.push(needsAuth ? { urls, username: entry.username as string, credential: entry.credential as string } : { urls });
  }
  return out;
}

export function hasTurn(servers: RTCIceServer[]): boolean {
  return servers.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => u.startsWith('turn')));
}

/** Check a TURN URL the player typed. Returns an error message, or null when it is fine. */
export function customRelayError(r: CustomRelay): string | null {
  const urls = splitUrls(r.urls);
  if (!urls.length) return 'Enter a relay address such as turn:relay.example.com:3478.';
  const bad = urls.find((u) => !/^turns?:[^\s]+$/.test(u));
  if (bad) return `"${bad}" is not a TURN address. It should start with turn: or turns:.`;
  if (!r.username || !r.credential) return 'A TURN relay needs a username and a password.';
  return null;
}

function splitUrls(s: string): string[] {
  return s
    .split(/[\s,]+/)
    .map((u) => u.trim())
    .filter(Boolean);
}

export function loadCustomRelay(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): CustomRelay | null {
  try {
    const r = JSON.parse(storage?.getItem(CUSTOM_KEY) ?? 'null') as CustomRelay | null;
    return r && typeof r.urls === 'string' && !customRelayError(r) ? r : null;
  } catch {
    return null;
  }
}

export function saveCustomRelay(r: CustomRelay | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage): void {
  if (!storage) return;
  if (r) storage.setItem(CUSTOM_KEY, JSON.stringify(r));
  else storage.removeItem(CUSTOM_KEY);
}

/**
 * Build the ICE server list: STUN, plus the player's own relay if set, plus fresh game relay
 * credentials if the Worker answers in time. Never throws: without a relay, direct connections
 * still work.
 */
export async function iceConfig(
  opts: { url?: string; fetchFn?: typeof fetch; timeoutMs?: number; custom?: CustomRelay | null; forceRelay?: boolean } = {},
): Promise<IceConfig> {
  const url = opts.url ?? RELAY_URL;
  const custom = opts.custom === undefined ? loadCustomRelay() : opts.custom;
  const servers = [...STUN];
  if (custom) servers.push({ urls: splitUrls(custom.urls), username: custom.username, credential: custom.credential });
  let note: string | undefined;
  let game = false;
  if (url) {
    const fetchFn = opts.fetchFn ?? globalThis.fetch.bind(globalThis);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 4000);
    try {
      const res = await fetchFn(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const relay = parseIceServers(await res.json()).filter((s) => hasTurn([s]));
      if (!relay.length) throw new Error('no TURN servers in the answer');
      servers.push(...relay);
      game = true;
    } catch (err) {
      note = `The relay could not be reached (${(err as Error).name === 'AbortError' ? 'timed out' : (err as Error).message}), so only a direct connection will be tried.`;
    } finally {
      clearTimeout(timer);
    }
  } else {
    note = 'No relay is set up for this site, so only a direct connection will be tried.';
  }
  const relay: RelaySource = game ? 'game' : custom ? 'custom' : 'none';
  const wantForce = opts.forceRelay ?? relayForcedByUrl();
  if (relay === 'none') return { servers, relay, note: wantForce ? `${note} Relay-only test mode is off because there is no relay.` : note, forceRelay: false };
  return { servers, relay, note: wantForce ? 'Relay-only test mode: this side connects only through the relay.' : undefined, forceRelay: wantForce };
}
