/**
 * Tower ATC Simulator: TURN credential Worker (Cloudflare Workers, free plan).
 *
 * The game is a static site, so it cannot keep a secret. This Worker keeps the Cloudflare TURN key
 * and hands each player credentials that expire after TTL_SECONDS. The browser calls it just before
 * creating an invite or reply code.
 *
 * Deployed by Cloudflare Workers Builds from this folder (config: relay/wrangler.jsonc) on every
 * push to master. The TURN key is stored only as two Worker secrets, set in the Cloudflare dashboard
 * (tower-atc-relay > Settings > Variables and Secrets): TURN_KEY_ID, TURN_KEY_API_TOKEN.
 *
 * Safety:
 * - The TURN key never leaves Cloudflare. Players get credentials that expire after TTL_SECONDS,
 *   so a copied password stops working on its own.
 * - Only the game's site (and localhost, for development) may ask from a browser. Origin can be
 *   faked outside a browser, so each IP address is also rate limited (RATE_LIMITER binding).
 * - Answers are never cached, and errors say nothing about the key.
 */
// The game's own domain. Exact match: lookalike domains are refused.
const DEFAULT_ORIGINS = 'https://twr.h0ld.me';
// Credentials must outlive the shift: a TURN relay refuses to renew an allocation once they expire,
// which would drop the game. Four hours covers any shift with room to spare.
const TTL_SECONDS = 4 * 60 * 60;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim());
    // Local development (npm run dev / preview / browser tests) runs on localhost.
    const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const cors = {
      'Access-Control-Allow-Origin': ok ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!ok) return new Response('This relay only serves the Tower ATC Simulator site.', { status: 403, headers: cors });
    if (env.RATE_LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return new Response('Too many requests. Wait a minute and try again.', { status: 429, headers: { ...cors, 'Retry-After': '60' } });
    }
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response('Relay not configured', { status: 503, headers: cors });

    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
    });
    if (!res.ok) return new Response('Relay unavailable', { status: 502, headers: cors });
    return new Response(await res.text(), {
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  },
};
