# Deploy the dashboard live (Cloudflare Pages)

> Status 2026-12-06 11:58 MYT: DEPLOYED and verified.
> Live demo: https://btcvaultguardian.pages.dev (project `btcvaultguardian`,
> deployment 6f40dbb2-60b2-46d6-91ee-a72c4b5d292d, stage `deploy` = success
> 2026-12-06 04:02:50 UTC). Verified 2026-12-06 11:58 MYT: production URL
> returns HTTP 200, 18,914 bytes (exact size of current index.html), ENS card
> present, vault address and btcvaultguardian.eth in the served file.
> Note: an earlier deployment (7365885d, created with a manifest before the
> asset upload) was superseded by this one and serves nothing live; it could
> not be deleted while it was the active production deployment.
> FAILED REDEPLOY 2026-12-06 ~13:51–13:57 MYT: three direct-upload attempts
> via the Cloudflare connector `execute` tool (manifest as {hash,size} object,
> then as hash string, keys "/index.html" then "index.html") all created
> deployments whose `deploy` stage reported success, but every one served
> HTTP 500/404 with 0 bytes — the file bytes do not survive the execute
> sandbox's FormData transport. Production was rolled back to 6f40dbb2 each
> time (verified stable: 3× HTTP 200, 18,914 bytes, sha256 423fbd87…).
> DO NOT retry redeploy through `cloudflare execute`. Use Option B (Claire
> drags dashboard/ into the Pages dashboard) or Option C (wrangler on her
> Mac). The deployed file still has the badge bug (`LIVE &middot; SEPOLIA`
> rendered as literal text) and predates nothing else — the sandbox
> dashboard/index.html (sha256 c157c001…, 18,908 bytes) has the badge fix.

## Why

The ENS prize **requires a live demo** — a video alone does not qualify.
The dashboard (`dashboard/index.html`) is the live demo: it fetches the
BTC price from CoinGecko and the ENS name, addresses, and text records
live from Sepolia in the visitor's browser. It also strengthens the Tachi
submission (a public link beats a local file).

## What gets deployed

Only the `dashboard/` folder: a single static `index.html`, no build step,
no server. The ethers library loads from the jsDelivr CDN; everything else
is client-side fetches (CoinGecko, Sepolia public RPC). Nothing secret is
in the file — no keys, no private data.

Suggested project name: `btcvaultguardian` → `https://btcvaultguardian.pages.dev`
(if taken, pick another name; the exact URL goes into the ETHGlobal form).

## Option A — Muse deploys (needs Claire's explicit go-ahead)

1. Claire says "go deploy" (or words to that effect).
2. Muse deploys via the connected Cloudflare flow (Cloudflare connector
   is already connected in this workspace).
3. Muse opens the Pages URL afterwards and confirms it returns 200 and
   serves the current file (ENS card present) before reporting success.
4. If the interactive authorization times out: **no files moved**. The
   fallback is a packaged zip Claire uploads herself (Option B), or a
   Pages API token set up only through the secure connection flow —
   never paste a token in chat.

## Option B — Claire deploys in the Cloudflare dashboard (~5 min)

1. Make sure the `dashboard/index.html` on your Mac is the latest one
   (with the ENS card — copy it from the repo after the latest sync).
2. Open https://dash.cloudflare.com → Workers & Pages → Create →
   Pages → **Upload assets**.
3. Project name: `btcvaultguardian` → Create project.
4. Drag the whole `dashboard/` folder in (it must contain `index.html`
   at its top level) → Deploy.
5. Open the `https://btcvaultguardian.pages.dev` link and check:
   - the BTC price refreshes (or says the fetch failed and shows the
     build-time price — either is honest);
   - the ENS card says **NOT REGISTERED YET** until the name is
     registered, then shows the live address and records.

## Option C — Wrangler CLI (from the repo, on her Mac)

```bash
npx wrangler pages deploy dashboard --project-name btcvaultguardian
```

Needs a Cloudflare login (`wrangler login`). Same verification as above.

## After deploy

- Put the live URL in the ETHGlobal project form (required for ENS).
- Re-deploy (same steps, same project) whenever `dashboard/index.html`
  changes — e.g. after the ENS name is registered, the card content
  changes automatically at runtime, so no re-deploy is needed for the
  ENS values themselves; only file changes need a re-deploy.

## 2026-12-06 ~19:07 MYT — WORKER-ROUTE REDEPLOY WORKED
- Deployed the dashboard as a self-contained worker to the EXISTING project
  `btcvaultguardian` (build: `dashboard-deploy/build.mjs` inlines index.html +
  agent.json into `dist/worker.js`; deploy: `dashboard-deploy/deploy.mjs` +
  `/opt/hatch/bin/cloudflare execute --arguments-json`).
- Deployment `3c483a39` (id 3c483a39-30c8-4d50-8c84-8988d39ce1ea), production.
  Verified: production https://btcvaultguardian.pages.dev/ HTTP 200, 18,908
  bytes, contains "LIVE · Sepolia" (badge fix live); /agent.json live with
  agentId 11999. Local test passed first (GET / 200, /agent.json 200, /nope 404).
- Rollback target if a future worker deploy breaks production: deployment
  6f40dbb2 (the 11:58 MYT static deploy).
- The static-file connector route still does NOT work (0-byte responses) —
  use the worker route for this project from now on.
