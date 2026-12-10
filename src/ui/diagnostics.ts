/**
 * The info screen's data: build, hosting, multiplayer link, relay, performance, storage and browser
 * support, plus a plain-text report for bug reports.
 *
 * Nothing secret goes in here: no TURN usernames or passwords, no relay keys, no network addresses
 * (candidate types only), and of stored data only key names, sizes and a summary of the save.
 */
import { hasTurn, parseIceServers } from '../net/ice';

export type Tone = 'ok' | 'warn' | 'bad';

export interface DiagRow {
  label: string;
  value: string;
  tone?: Tone;
}

export interface DiagSection {
  title: string;
  rows: DiagRow[];
}

// ---------------------------------------------------------------------------
// Frame rate
// ---------------------------------------------------------------------------

/** Rolling frame timing over the last couple of seconds. */
export class FpsMeter {
  private times: number[] = [];
  private last = 0;

  constructor(private readonly size = 120) {}

  tick(now: number): void {
    if (this.last) {
      const dt = now - this.last;
      // A hidden tab pauses frames: a long gap is not a slow frame.
      if (dt > 0 && dt < 1000) {
        this.times.push(dt);
        if (this.times.length > this.size) this.times.shift();
      }
    }
    this.last = now;
  }

  reset(): void {
    this.times = [];
    this.last = 0;
  }

  /** Frames per second, average frame time, 95th percentile and worst frame (ms). */
  stats(): { fps: number; avgMs: number; p95Ms: number; worstMs: number; samples: number } | null {
    const n = this.times.length;
    if (n < 5) return null;
    const avg = this.times.reduce((a, b) => a + b, 0) / n;
    const sorted = [...this.times].sort((a, b) => a - b);
    return { fps: 1000 / avg, avgMs: avg, p95Ms: sorted[Math.min(n - 1, Math.floor(n * 0.95))], worstMs: sorted[n - 1], samples: n };
  }
}

// ---------------------------------------------------------------------------
// Recent errors
// ---------------------------------------------------------------------------

export interface LoggedError {
  at: number;
  message: string;
}

const errors: LoggedError[] = [];

/** Keep the last few uncaught errors so a bug report can include them. */
export function recordError(message: string, at = Date.now()): void {
  errors.push({ at, message: message.slice(0, 300) });
  if (errors.length > 10) errors.shift();
}

export function recentErrors(): readonly LoggedError[] {
  return errors;
}

export function installErrorLog(win: Window = window): void {
  win.addEventListener('error', (e) => recordError(e.message || String(e.error ?? 'Error')));
  win.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string } | undefined;
    recordError(`Unhandled rejection: ${r?.message ?? String(e.reason)}`);
  });
}

// ---------------------------------------------------------------------------
// Hosting
// ---------------------------------------------------------------------------

/** Where this copy of the game is served from. */
export function deployOrigin(loc: Pick<Location, 'protocol' | 'hostname' | 'origin'>): string {
  const h = loc.hostname;
  if (loc.protocol === 'file:') return 'Local file (single-file build)';
  if (h === 'twr.h0ld.me') return 'Cloudflare Workers (production)';
  if (h.endsWith('.workers.dev')) return 'Cloudflare Workers (preview)';
  if (h.endsWith('.github.io')) return 'GitHub Pages (retired, should redirect)';
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') return 'Local development server';
  return 'Other host';
}

// ---------------------------------------------------------------------------
// Relay probe
// ---------------------------------------------------------------------------

export interface RelayProbe {
  ok: boolean;
  status?: number;
  ms: number;
  /** TURN servers in the answer and the transports they offer. Never the credentials. */
  turnServers?: number;
  transports?: string[];
  error?: string;
}

/** Ask the relay Worker for credentials once and report how it went (the credentials are dropped). */
export async function probeRelay(url: string, fetchFn: typeof fetch = globalThis.fetch.bind(globalThis), timeoutMs = 5000, now: () => number = () => performance.now()): Promise<RelayProbe> {
  const t0 = now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: ctrl.signal, cache: 'no-store' });
    const ms = Math.round(now() - t0);
    if (!res.ok) {
      const why = res.status === 403 ? 'this site is not on the relay allowlist' : res.status === 429 ? 'rate limited, wait a minute' : res.status === 503 ? 'relay not configured' : `HTTP ${res.status}`;
      return { ok: false, status: res.status, ms, error: why };
    }
    const turn = parseIceServers(await res.json()).filter((s) => hasTurn([s]));
    const urls = turn.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]));
    const transports = [...new Set(urls.map(transportOf))].sort();
    return { ok: turn.length > 0, status: res.status, ms, turnServers: urls.length, transports, error: turn.length ? undefined : 'no TURN servers in the answer' };
  } catch (err) {
    const e = err as Error;
    return { ok: false, ms: Math.round(now() - t0), error: e.name === 'AbortError' ? 'timed out' : e.message || 'network error' };
  } finally {
    clearTimeout(timer);
  }
}

/** "turns:host:443?transport=tcp" -> "TLS/443". */
export function transportOf(url: string): string {
  const tls = url.startsWith('turns:');
  const port = /:(\d+)(\?|$)/.exec(url)?.[1] ?? '';
  const t = /transport=(\w+)/.exec(url)?.[1]?.toUpperCase() ?? (tls ? 'TCP' : 'UDP');
  return `${tls ? 'TLS' : t}${port ? `/${port}` : ''}`;
}

// ---------------------------------------------------------------------------
// Browser support
// ---------------------------------------------------------------------------

export interface WebGLInfo {
  version: 'WebGL 2' | 'WebGL 1' | 'none';
  renderer?: string;
}

/** Whether the 3D view can run, and on what GPU. The test context is released right away. */
export function webglInfo(doc: Document = document): WebGLInfo {
  try {
    const c = doc.createElement('canvas');
    const gl2 = c.getContext('webgl2');
    const gl = (gl2 ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return { version: 'none' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { version: gl2 ? 'WebGL 2' : 'WebGL 1', renderer: renderer || undefined };
  } catch {
    return { version: 'none' };
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/** The game's own keys in browser storage, with their sizes. Values are never shown. */
export function storageRows(storage: Pick<Storage, 'length' | 'key' | 'getItem'> | undefined): DiagRow[] {
  if (!storage) return [{ label: 'Browser storage', value: 'unavailable', tone: 'warn' }];
  const rows: DiagRow[] = [];
  let total = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && (k.startsWith('tower-atc') || k.startsWith('atc.'))) keys.push(k);
    }
    for (const k of keys.sort()) {
      const size = (storage.getItem(k) ?? '').length;
      total += size;
      rows.push({ label: k, value: bytes(size) });
    }
  } catch {
    return [{ label: 'Browser storage', value: 'blocked', tone: 'warn' }];
  }
  rows.unshift({ label: 'Game data stored', value: rows.length ? `${rows.length} keys, ${bytes(total)}` : 'none' });
  return rows;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function candidateSummary(c: Record<string, number>): string {
  const order = ['host', 'srflx', 'prflx', 'relay'];
  const keys = Object.keys(c).sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9));
  return keys.length ? keys.map((k) => `${k} ${c[k]}`).join(', ') : 'none';
}

/** Plain-text report for pasting into a bug report. */
export function formatReport(sections: DiagSection[], at = new Date()): string {
  const lines = [`Tower ATC Simulator diagnostics, ${at.toISOString()}`];
  for (const s of sections) {
    lines.push('', `[${s.title}]`);
    const w = Math.max(...s.rows.map((r) => r.label.length), 0);
    for (const r of s.rows) lines.push(`${r.label.padEnd(w)}  ${r.value}`);
  }
  return lines.join('\n');
}

/** Removes anything that looks like a credential from a report, as a last line of defence. */
export function redact(text: string): string {
  return text.replace(/("?(?:username|credential|password|token|key)"?\s*[:=]\s*)("[^"]*"|\S+)/gi, '$1[hidden]');
}
