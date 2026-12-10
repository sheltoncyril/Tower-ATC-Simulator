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
  in Cloudflare, as the relay Worker's secrets. Players get
  credentials that expire on their own after 4 hours (they must outlive a shift, because the relay
  will not renew a connection with expired credentials).
- **Only the game may ask.** The Worker answers browsers on `https://twr.h0ld.me` (the game) and
  `localhost` (development) only. Origins are compared exactly, so lookalike domains are refused.
- **Rate limited.** Each IP address may ask 10 times a minute (a player needs one per code), so a
  script cannot farm credentials. The limit is a Workers rate-limit binding (`relay/wrangler.jsonc`).
- **Errors say nothing.** Failures return a plain status, never the key or Cloudflare's answer.
- **Cost.** Cloudflare's TURN service is free for the first 1,000 GB, then $0.05 per GB. A two-player
  shift sends a few megabytes, so normal play stays far below that. Set a billing notification in
  the Cloudflare dashboard if you want to be told about unusual use.

## Deploys

Cloudflare **Workers Builds** watches the repository and deploys on every push to `master`:

| Worker | Address | Root directory | Build command | Deploy command |
| --- | --- | --- | --- | --- |
| `tower-atc` (the game) | `twr.h0ld.me` | `/` | `npm ci && npm run build` | `npx wrangler deploy` |
| `tower-atc-relay` | `jetway.h0ld.me` | `relay` | (none) | `npx wrangler deploy` |

Wrangler creates the two DNS records itself. The TURN key exists only as the relay Worker's secrets
`TURN_KEY_ID` and `TURN_KEY_API_TOKEN` (**tower-atc-relay → Settings → Variables and Secrets**);
nothing about Cloudflare is stored in GitHub. `public/_headers` adds security headers to the game
(no framing, no sniffing, HSTS, microphone only for the game's own voice input).

Note that Workers Builds does not wait for GitHub CI. CI still runs on every pull request, and PRs are
merged only when it passes.

To rotate the TURN key: create a new key under **Realtime → TURN Server**, replace the two secrets on
the relay Worker (they apply at once, no redeploy needed), then delete the old key.

The old address `sheltoncyril.github.io/Tower-ATC-Simulator/` serves only a forwarding page
(`redirect/`). Browsers keep saved progress per address, so progress saved there stays there.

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
