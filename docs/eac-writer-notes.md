# EAC grant + agent.lastDecision writer — notes (Workstream A)

> 2026-12-06 ~13:30 MYT. Testnet only (Sepolia + Tachi Signet), no mainnet, no real money.
> Status: **code complete and verified as far as possible without the owner's grant and without funding. No live on-chain write has happened yet** — the agent wallet has 0 Sepolia ETH and the grant has not been made, so nothing could be sent even by accident.

## What was built

| File | What it does |
|---|---|
| `lib/ens-write.mjs` (new) | Writer library: `buildLastDecisionValue()`, `setTextCalldata()`, `getAgentSigner()`, `checkWriteReady()` (pre-flight: chain check, name→signer match, eth_call simulation = grant check, balance check), `writeLastDecision()` (send + read-back verify), `writeLastDecisionWithEnv()`. Re-exports the EAC helpers from `lib/ens.mjs`. |
| `scripts/set-last-decision.mjs` (new) | CLI (see below). |
| `agent/agent.mjs` (edited, additive only) | After a run, if `target === "signet"` and `ENS_WRITE_LAST_DECISION=1` and `ENS_NAME` is set, writes the outcome into `agent.lastDecision`. Any failure is a warning only — the run result is unaffected, and `result.lastDecisionWrite` records `{ attempted, ok, txHash, error }`. Local runs never write (a ganache decision is not a real decision). |
| `package.json` (edited) | Two new scripts (below). |

New npm scripts:

```bash
npm run ens:set-last-decision:dry   # no key needed, nothing sent — encoding proof + grant/funding check
npm run ens:set-last-decision       # sends the write (needs key + funds + grant)
```

### How to run (on the Mac, where the real agent key lives)

Manual write from an agent run result:

```bash
node agent/agent.mjs --scenario A --mock --signet > /tmp/run-a.json   # existing flow; JSON is printed at the end
npm run ens:set-last-decision -- --from-run /tmp/run-a.json --dry-run  # check first
npm run ens:set-last-decision -- --from-run /tmp/run-a.json            # send + verify read-back
```

Or write an arbitrary value:

```bash
npm run ens:set-last-decision -- --value '{"scenario":"A","mode":"mock","outcome":"Executed","amountTestUsd":"38689.0","to":"0x707c…","tx":"0x…","vault":"0x3e56…","network":"Tachi Signet"}'
```

Automatic write after every signet run — add to the Mac `.env` (no new secret needed; the existing `TACHI_PRIVATE_KEY` is reused as the agent key):

```
ENS_NAME=btcvaultguardian.eth
ENS_RECIPIENT_NAME=strategy.btcvaultguardian.eth
ENS_AGENT_ADDRESS=0x707c46b9573b50bb6508af7abea4babf3d9c0af5
ENS_WRITE_LAST_DECISION=1
```

Then any `node agent/agent.mjs --mock --signet` / `--live --signet` run writes its outcome at the end. If the write can't happen (no grant yet, no funds, RPC down) the run still completes normally and logs `ens: WARNING — lastDecision write skipped/failed (...)`.

### What gets written

A compact JSON line (~310 chars), e.g.:

```json
{"ts":"2026-12-06T05:32:07.992Z","scenario":"A","mode":"mock","outcome":"Executed","amountTestUsd":"50000.0","to":"0xC05D…","tx":"0x1f80…","vault":"0x03d6…","network":"Tachi Signet"}
```

Rejected runs write `"outcome":"Rejected:3"` (or `:2`/`:1`/`:4`). Built by `buildLastDecisionValue()` from the agent run result.

### Safety rules in the code (do not weaken)

- Sepolia only (chainId 11155111) — any other chain is refused.
- Key from env only: `ENS_AGENT_PRIVATE_KEY` (preferred) or `TACHI_PRIVATE_KEY`. Never written to a file, never logged. `.env` is gitignored.
- The signer address MUST match the address `btcvaultguardian.eth` resolves to. A key for any other wallet is refused before anything is sent.
- Before sending, the write is simulated with `eth_call` from the agent address. A missing EAC grant makes the simulation revert, and the script aborts with zero gas spent.
- Only the key `agent.lastDecision` is ever written. Any other key would revert on-chain anyway (the grant is scoped to this key).

## What the owner (Claire) must do — in order

### Step 1 — Fund the agent wallet (2 min, Sepolia Etherscan / OKX Wallet)

The agent wallet has **0 Sepolia ETH** and cannot pay gas. Send Sepolia ETH from the owner wallet to the agent wallet:

- From (owner): `0x5B1E53ae54083487C1b5F169241D840C3BE47d87` (balance 0.0495 Sepolia ETH, checked 2026-12-06 ~13:30 MYT)
- To (agent): `0x707c46b9573b50bb6508af7abea4babf3d9c0af5`
- **Amount: 0.01 Sepolia ETH.** A `setText` tx costs well under 0.001 ETH at normal Sepolia gas prices, so 0.01 covers dozens of writes. Sending more is unnecessary; sending less (e.g. 0.002) would still work but leaves little margin.

Sandbox faucet attempts (all failed, no login/CAPTCHA the sandbox can complete):
- pk910 Sepolia PoW faucet (`sepolia-faucet.pk910.de`) is up and funded (~13,385 ETH) and its API is reachable, but `startSession` now returns `INVALID_CAPTCHA — captcha token missing`. Cannot be completed headlessly.
- Chainlink / Alchemy / Google Cloud Sepolia faucets all need a wallet-connect or account login, also not completable from the sandbox.
- So the owner's own transfer is the way: she already has 0.0495 Sepolia ETH.

### Step 2 — The EAC grant (5 min, browser, OKX Wallet as owner)

This is the "one-door key": it lets the agent wallet change **only** the text record `agent.lastDecision`, on any name this resolver serves (per ENS docs there is no per-name scoping — acceptable here because the key is just a decision log). It cannot change the address record, any other text record, ownership, or the resolver.

1. Open Sepolia Etherscan at the resolver contract (verified live 2026-12-06 via `npm run ens:resolve` — this is the resolver `btcvaultguardian.eth` actually uses):
   `https://sepolia.etherscan.io/address/0xCDe326fE64F0435D351e5B23E8e341Ed10601958`
2. Contract → **Write Contract** → connect wallet → choose **OKX Wallet**, network **Sepolia**, account = the owner `0x5B1E53ae54083487C1b5F169241D840C3BE47d87`.
3. Find `grantSetterRoles` and fill in exactly:
   - `setter`:
     ```
     0xc7279f880000000000000000000000000000000000000000000000000000000000000060000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000000c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000126167656e742e6c6173744465636973696f6e00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
     ```
     (This is `encodeSetTextSetter()` output for `agent.lastDecision` — verified byte-for-byte against `ENS-REGISTRATION.md` step 5 on 2026-12-06. The name/value parts are ignored by the resolver; only the selector `0xc7279f88` and the key matter.)
   - `account`: `0x707c46b9573b50bb6508af7abea4babf3d9c0af5` (agent wallet)
4. Send the transaction. Gas is Sepolia ETH from the owner wallet (small).
5. Confirm it worked (no browser needed): on the Mac, run
   `npm run ens:set-last-decision:dry`
   It must print `pre-flight: OK — … setText simulation PASSED (EAC grant is in place)`. If it still says the simulation reverted, the grant did not land (wrong account, wrong resolver, or the tx failed) — do not proceed to a live write.

### Step 3 — First live write (1 min, Mac terminal)

After funding + grant are both done:

```bash
npm run ens:set-last-decision -- --from-run /tmp/run-a.json
# or let the next signet agent run write automatically (needs ENS_WRITE_LAST_DECISION=1 in .env)
```

Then verify the record is live:

```bash
npm run ens:resolve -- btcvaultguardian.eth agent.lastDecision
```

### Revoke the grant (any time, owner only)

Same resolver contract on Sepolia Etherscan → Write Contract → `revokeRoles`, connected as the owner:

- `resource`: `0x810ba60fe18089def2fdf77b64a688ad395af61cdb905f1a5a08c6590ea84159` (= keccak256 of `agent.lastDecision`, verified against the doc)
- `roleBitmap`: `16` (= `ROLE_SET_TEXT` = 1<<4)
- `account`: `0x707c46b9573b50bb6508af7abea4babf3d9c0af5`

## Verification done (2026-12-06, sandbox)

- [x] `encodeSetTextSetter("agent.lastDecision")` output == the setter bytes in `ENS-REGISTRATION.md` step 5, byte-for-byte. `textKeyResource()` == the documented revoke resource `0x810ba60f…4159`. `ROLE_SET_TEXT` = 16, selector `0xc7279f88`.
- [x] `npm test` — **40 passed, 0 failed** (contract tests; agent/demo untouched in behaviour).
- [x] Live Sepolia reads: agent wallet `0x707c…c0af5` = **0.0 Sepolia ETH**; owner `0x5B1E…d87` = **0.04946 Sepolia ETH**; resolver `0xCDe326…1958`; `agent.lastDecision` currently **unset** (via `npm run ens:resolve`).
- [x] Dry-run (`npm run ens:set-last-decision:dry`): prints the exact calldata, current record (unset), funding notice, and the pre-flight simulation **reverts with custom error `0x4b27a133` whose data embeds the resource hash, role 16 and the agent address** — live proof the resolver is enforcing the (missing) grant. Exit 2, nothing sent.
- [x] No-key failure: with both key vars empty, the script fails cleanly (`NO_AGENT_KEY`, exit 2, no key material printed).
- [x] Wrong-wallet failure: the sandbox `.env` key belongs to a different wallet (`0x76b3…`, not the agent `0x707c…`) — the script refuses with `KEY_ADDRESS_MISMATCH` before any send (exit 2). This is the expected sandbox state: the real agent key lives only in the Mac `.env`.
- [x] `--from-run` value building: verified against a real local agent run result (scenario A, Executed, 50000.0 TestUSD) — correct JSON value, dry-run only.
- [x] Agent wiring: `ENS_NAME` + `ENS_WRITE_LAST_DECISION=1` local run completes normally (exit 0), logs `ens: lastDecision write skipped (local run …)`, result contains `lastDecisionWrite: { attempted: false, … }`. Default run with no env flags also passes (Executed, receipt 1).
- [x] No key material in any new/changed file (grep). `README.md` and `ENS-REGISTRATION.md` not touched by this workstream (their git diffs are from other workstreams / earlier edits).

## Still needs the user (cannot be done from the sandbox)

1. **Send 0.01 Sepolia ETH** owner → agent wallet (Step 1 above).
2. **Run the EAC grant** in her browser with OKX Wallet (Step 2 above).
3. **First live write** from her Mac (Step 3) — needs the real agent key in the Mac `.env` (already there as `TACHI_PRIVATE_KEY`; nothing new to paste). After that, `npm run ens:resolve -- btcvaultguardian.eth agent.lastDecision` must show the written JSON; that read-back is the proof the loop works end to end.
4. Optional: set `ENS_WRITE_LAST_DECISION=1` in the Mac `.env` so signet runs write automatically.

## Known limits / notes for the coordinator

- The writer reuses `TACHI_PRIVATE_KEY` as the agent key because the agent wallet IS the Tachi agent wallet (same address). If the project ever separates the Sepolia identity key from the Tachi key, set `ENS_AGENT_PRIVATE_KEY` instead — the code already prefers it.
- `docs/` is a new directory in this repo (no `docs/` existed before; only `dashboard/DEPLOY.md`). The notes file lives at `docs/eac-writer-notes.md` per the task.
- The demo video / submission deadline is tonight (target Dec 6 20:00 MYT, hard cutoff Dec 7 01:00 MYT). Nothing here blocks the video: the grant + funding + first write are all optional polish for the ENS prize story. If they don't land in time, the ENS name, records, subnames and live demo already stand on their own — the `agent.lastDecision` write is an enhancement, not a dependency.
