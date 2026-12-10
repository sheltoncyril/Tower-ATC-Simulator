# Multiplayer relay

Multiplayer is peer to peer (WebRTC). Most of the time the two browsers reach each other directly,
helped by public STUN servers. Some networks block that: office, school and hotel firewalls, many
mobile carriers, and home routers with symmetric NAT on both ends. For those, the game uses a
**TURN relay**: a server that both players connect out to, which passes the game traffic between them.
The traffic stays encrypted end to end (DTLS), so the relay only sees scrambled packets.

## How it fits together

```
browser ──GET──▶ Cloudflare Worker (relay/worker.js) ──POST──▶ Cloudflare TURN API
   ▲                 holds the TURN key as a secret              returns credentials
   └──── short-lived username + password ◀───────────────────────────┘
browser ◀════ WebRTC, direct if possible, else via turn.cloudflare.com ════▶ browser
```

1. Before creating an invite or reply code, the game asks the Worker for relay credentials
   (`src/net/ice.ts`, `RELAY_URL`). It waits at most 4 seconds; if the Worker is down, the game
   still tries a direct link.
2. The Worker checks the request and asks Cloudflare for credentials that expire after 4 hours.
3. The credentials go into the code's ICE candidates. WebRTC tries every path and keeps the best
   working one, so the relay is only used when a direct link fails.

## Why it is safe

- **No secret in the site.** The site is public, so anything in it is public. The TURN key lives only
  in Cloudflare (Worker secrets) and in the repository's encrypted Actions secrets. Players get
  credentials that expire on their own after 4 hours (they must outlive a shift, because the relay
  will not renew a connection with expired credentials).
- **Only the game may ask.** The Worker answers browsers on `https://twr.h0ld.me` (the game),
  `https://sheltoncyril.github.io` (the old address, during the move) and `localhost`
  (development) only. Origins are compared exactly, so lookalike domains are refused.
- **Rate limited.** Each IP address may ask 10 times a minute (a player needs one per code), so a
  script cannot farm credentials. The limit is a Workers rate-limit binding (`relay/wrangler.jsonc`).
- **Errors say nothing.** Failures return a plain status, never the key or Cloudflare's answer.
- **Cost.** Cloudflare's TURN service is free for the first 1,000 GB, then $0.05 per GB. A two-player
  shift sends a few megabytes, so normal play stays far below that. Set a billing notification in
  the Cloudflare dashboard if you want to be told about unusual use.

## One-time setup

You need a free Cloudflare account. Nothing here asks for a card.

1. **Create the account** at https://dash.cloudflare.com/sign-up and open **Workers & Pages** once,
   so Cloudflare gives the account its `workers.dev` subdomain.
2. **Create a TURN key.** In the dashboard open **Realtime**, then **TURN Server**, and create a key
   (any name, for example `tower-atc`). Copy the **Key ID** and the **API token** it shows. The token
   is shown once.
3. **Create a deploy token.** Open **My Profile → API Tokens → Create Token**, use the **Edit
   Cloudflare Workers** template, choose your account, and create it. Copy the token. Also copy your
   **Account ID** (shown on the Workers & Pages overview, right side).
4. **Store the four values in GitHub**, never in a file: in the repository open **Settings → Secrets
   and variables → Actions → New repository secret** and add
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`.
5. **Deploy.** Run **Actions → Deploy relay → Run workflow**. It also runs on every change to
   `relay/` merged to master. The Worker is served at `https://jetway.h0ld.me` (Wrangler creates that
   DNS record itself) and at `https://tower-atc-relay.<your-subdomain>.workers.dev` as a fallback.
   `RELAY_URL` in `src/net/ice.ts` is `https://jetway.h0ld.me/`.

The deploy token needs to manage the `twr` and `jetway` records on `h0ld.me`. Create it from the
**Edit Cloudflare Workers** template and add **Zone → DNS → Edit** for the `h0ld.me` zone. If a deploy
fails with an authentication or permission error on the route, edit the token (**My Profile → API
Tokens → Edit**) and check those two.

## Domains

| Address | What | Where it runs |
| --- | --- | --- |
| `twr.h0ld.me` | the game | Cloudflare Workers static assets (`wrangler.jsonc`, `dist/`) |
| `jetway.h0ld.me` | relay credential Worker | Cloudflare Workers (`relay/wrangler.jsonc`) |
| `sheltoncyril.github.io/Tower-ATC-Simulator/` | the game, old address | GitHub Pages (still deployed during the move) |

The site deploys from `.github/workflows/deploy-cloudflare.yml` after CI passes on master, with the
same `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Wrangler creates the `twr` DNS record
itself, so there is nothing to add by hand; there must not already be a `twr` record in the zone.
`public/_headers` adds security headers (no framing, no sniffing, HSTS, microphone only for the
game's own voice input).

Browsers keep saved progress and settings per address, so progress saved on the GitHub Pages address
does not carry over to `twr.h0ld.me`. Once everyone has moved, GitHub Pages can be switched off in
**Settings → Pages** and `deploy.yml` removed.

## Testing the relay

Add `?relay=force` to the game's address (`https://twr.h0ld.me/?relay=force`) on one side. That side
then connects only through the relay, and the Host or Join dialog says "Relay-only test mode". You can
test alone with two windows on one computer (one normal, one private, so they don't share saved
data): host in one with `?relay=force`, join from the other. After connecting, the radio log says
"Connected to the other controller through the relay".

## Your own relay

Under **Connection settings** in the Host and Join dialogs a player can enter any TURN server
(`turn:` or `turns:` address, username, password). It is kept in that browser's local storage and
used alongside the game's relay.
