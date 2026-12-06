# Onchain agent registry research — BTC Vault Guardian (ERC-8004 / ENSIP-25)

Date: 2026-12-06. Workstream C. Author: research subagent (no browser, no private key — nothing below was submitted on-chain).
Scope: testnet ONLY (Ethereum Sepolia, chain ID 11155111). No mainnet, no real money.
Status of the project at time of writing: **no registry entry exists yet**. `agent.registry` is correctly unset. Nothing in this file invents an entry ID, URI, or transaction hash.

## Verdict (one line)

**YES — a usable Sepolia registry exists.** The canonical ERC-8004 Identity Registry is live and verified on Sepolia at `0x8004A818BFB912233c491871b3d84c89A494BD9e`. Registration is one `register()` call (no protocol fee, Sepolia gas only), and the ENS link is a standard ENSIP-25 text record. The exact `agent.registry` value cannot be written until the mint returns the agent ID — the key template is given in §5, with `<agentId>` as the only unknown.

## 1. What ERC-8004 is

ERC-8004 "Trustless Agents" (Draft EIP, created 2025-08-13, authors Marco De Rossi, Davide Crapis, Jordan Ellis, Erik Reppel) defines three per-chain singleton registries for discovering and trusting AI agents:

| Registry | Purpose | Sepolia address (canonical) |
|---|---|---|
| Identity Registry | ERC-721 NFT per agent; `tokenURI` = agent registration file | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| Reputation Registry | Signed feedback signals about agents | `0x8004B663056A597Dffe9eCcC1965A193B7388713` |
| Validation Registry | Hooks for independent validator checks (TEE / zkML / stake) | `0x8004Cb1BF31DAf7788923b405b754f57acEB4272` |

An agent is globally identified by `agentRegistry` = `eip155:<chainId>:<identityRegistry>` plus `agentId` = the ERC-721 tokenId. For this project that will be `eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e:<agentId>`.

Mainnet equivalents (NOT to be used — testnet-only policy): Identity `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, Reputation `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`, Validation `0x8004Cb1BF31DAf7788923b405b754f57acEB4272`.

## 2. Sepolia deployment verification (done on-chain, not trusted from blogs)

Verified 2026-12-06 ~13:30 MYT via public Sepolia RPC `https://ethereum-sepolia-rpc.publicnode.com` (chain ID confirmed 11155111) using ethers v6, script run from `~/workspace/dorahacks/tachi` (scripts were temporary and deleted afterwards):

| Check | Result |
|---|---|
| Identity Registry `0x8004A818…BD9e` — code exists | ✅ 130 bytes (UUPS proxy) |
| `name()` / `symbol()` | `AgentIdentity` / `AGENT` ✅ |
| `supportsInterface(0x80ac58cd)` ERC-721 / `(0x5b5e139f)` metadata | both `true` ✅ |
| `getVersion()` | `"2.0.0"` ✅ |
| ERC-1967 implementation slot | `0x7274e874ca62410a93bd8bf61c69d8045e399c02` — matches the implementation address independently verified by AgentFi on 2026-10-07 (see sources) ✅ |
| `owner()` | `0x547289319C3e6aedB179C0b8e8aF0B5ACd062603` (proxy admin/owner) |
| Reputation Registry `0x8004B663…8713` — code exists | ✅ 130 bytes (UUPS proxy) |
| Reputation `getIdentityRegistry()` | returns `0x8004A818BFB912233c491871b3d84c89A494BD9e` — the two registries point at each other ✅ |
| Validation Registry `0x8004Cb1B…4272` — code exists | ✅ 130 bytes; `getIdentityRegistry()` also returns the Identity address ✅ |
| Registry is live with real agents | `ownerOf(0)`, `ownerOf(1)`, `ownerOf(2)` all return `0xA7132182Cbc0ceA8bE148FDE88faaD3BB9410d48`; `tokenURI(1)` = `ipfs://QmXFE7C3FJb7QmaHxeNPrQ9FYAiRqJwGjCMTLiewroZVko` ✅ |
| Owner wallet `0x5B1E53ae54083487C1b5F169241D840C3BE47d87` holds no agent NFT yet | `balanceOf` = 0 — confirms no entry exists for this project ✅ |

Notes / limits:
- `totalSupply()` reverts on the Identity Registry (no ERC-721Enumerable); agent count cannot be read that way. Not needed: the agentId is returned by the mint transaction itself.
- `eth_getLogs` for `Registered` events failed on the public RPC ("pruned history unavailable"); history was not needed for the verdict.
- One conflicting source exists (see §6): an older pre-2026 Sepolia deployment at Identity `0x8004a6090Cd10A7288092483047B097295Fb8847` still has code and answers `name() = AgentIdentity`. It is superseded — see §6 for why the vanity addresses above are the canonical ones.

## 3. Registration flow (exact)

From EIP-8004 §"Registration" and the Altana/Quicknode docs (both confirm `register` / `setAgentURI` are `nonpayable` — no protocol fee, gas only):

```solidity
function register(string agentURI) external returns (uint256 agentId)
function register(string agentURI, MetadataEntry[] calldata metadata) external returns (uint256 agentId)
function register() external returns (uint256 agentId)   // agentURI added later with setAgentURI()
function setAgentURI(uint256 agentId, string calldata newURI) external
function getAgentWallet(uint256 agentId) external view returns (address)
function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes calldata signature) external
```

Two-phase flow (the documented pattern — the registration file must contain the agentId, which is only known after minting, so mint first, then patch):

1. **Mint** — owner wallet (`0x5B1E53ae54083487C1b5F169241D840C3BE47d87`, the user's OKX Wallet) calls `register()` with no arguments on the Identity Registry `0x8004A818BFB912233c491871b3d84c89A494BD9e` on Sepolia. The transaction mints an ERC-721 NFT to the owner wallet; the `Registered` event / receipt gives the `agentId`. `agentWallet` is automatically set to the minter's address (the owner wallet). Cost: Sepolia gas only, no protocol fee.
2. **Publish the registration file** — host the agent's registration JSON (template in §4) at a stable URL. Recommended: `https://btcvaultguardian.pages.dev/agent.json` (the live demo site the project already controls). `ipfs://` or a `data:application/json;base64,…` URI are also valid per the spec.
3. **Point the NFT at the file** — owner calls `setAgentURI(agentId, "https://btcvaultguardian.pages.dev/agent.json")`.
4. **Set the ENS link** — owner sets the ENSIP-25 text record on `btcvaultguardian.eth` (Sepolia), key template in §5, value `1`.
5. **Verify** — `ownerOf(agentId)` = owner wallet; `tokenURI(agentId)` = the file URL; `8004scan.io` should index the agent; the ENS App (Sepolia network) Agents section should show the link.

Optional later steps (not required for the ENS link):
- `setAgentWallet(agentId, 0x707c46b9573b50bb6508af7abea4babf3d9c0af5, deadline, signature)` — moves the payment/receiving wallet from the owner wallet to the agent wallet. Requires an EIP-712 signature from the agent wallet proving control. Do this only if the coordinator wants the agent wallet as the on-chain payment address.
- Reputation: anyone except the owner can call `giveFeedback(agentId, …)` on the Reputation Registry. Nothing to do pre-submission.

### Owner steps in the browser (she signs with OKX Wallet; no one else can do this)

Preparation (coordinator/agent side, before she clicks anything):
- a. Create `agent.json` in the Pages site (template §4, with `registrations: []` for now) and deploy it so `https://btcvaultguardian.pages.dev/agent.json` resolves.
- b. Confirm she has Sepolia test ETH in the owner wallet for 2–3 transactions (mint + setAgentURI + ENS text record). Sepolia faucet if needed.

Step 1 — mint:
- 1. Open Sepolia Etherscan → contract `0x8004A818BFB912233c491871b3d84c89A494BD9e` → **Contract → Write Contract → Connect Wallet** (OKX Wallet, Sepolia network, account `0x5B1E53ae54083487C1b5F169241D840C3BE47d87`).
- 2. Call `register()` (the no-argument overload). Confirm in OKX Wallet. Wait for confirmation.
- 3. Read the `agentId` from the transaction receipt (`Registered` event) or the Etherscan transaction page.
- If the Etherscan Write tab is unavailable (contract not verified on Sepolia Etherscan): fallback is Remix IDE (remix.ethereum.org) — paste the `IIdentityRegistry` ABI (`register()`, `setAgentURI(uint256,string)`), "At Address" `0x8004A818BFB912233c491871b3d84c89A494BD9e`, connect OKX Wallet (Injected Provider, Sepolia), call the same functions. A third option is the Stack registration wizard at https://stack.perkos.xyz/agents/register, which prepares the calldata for the canonical registry — but its Sepolia support was not verified, so treat it as a convenience, not the primary path.

Step 2 — finish the registration file:
- 4. Fill the real `agentId` into `agent.json` (`registrations[0].agentId` and the `agentRegistry` string), redeploy the Pages site.

Step 3 — link the NFT to the file:
- 5. Same Etherscan Write Contract tab (or Remix): call `setAgentURI(agentId, "https://btcvaultguardian.pages.dev/agent.json")`. Confirm in OKX Wallet.

Step 4 — link the ENS name to the registry entry (ENSIP-25):
- 6. ENS App (app.ens.domains, **Sepolia network**, connected with OKX Wallet) → `btcvaultguardian.eth` → **EDIT** → text records → **Add custom record** (custom records require an upgraded name; if the App refuses the key, use the resolver fallback in step 7).
- 7. Key (copy exactly, replacing `<agentId>` with the real number):
  `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][<agentId>]`
  Value: `1`
- 8. **PUBLISH** → confirm in OKX Wallet.
- Fallback if the ENS App won't accept the custom key: call `setText` on the resolver `0xCDe326fE64F0435D351e5B23E8e341Ed10601958` directly (Etherscan Sepolia Write Contract or Remix) with node = namehash(`btcvaultguardian.eth`), key = the string above, value = `1`. Same owner wallet, same Sepolia network.

Step 5 — verify:
- 9. `ownerOf(agentId)` on the Identity Registry = `0x5B1E53ae54083487C1b5F169241D840C3BE47d87`; `tokenURI(agentId)` = the `agent.json` URL; check the agent appears on 8004scan; check the ENS App Agents section on Sepolia shows the entry.

## 4. Registration file template (`agent.json`)

Per EIP-8004 §"Agent URI and Agent Registration File". Host at `https://btcvaultguardian.pages.dev/agent.json`. The `registrations` entry is what makes the ENSIP-25 link two-sided (the registry entry declares the ENS name; the ENS name's text record confirms it). The `ENS` service endpoint is the spec's own example of an ENS endpoint type.

```json
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "BTC Vault Guardian",
  "description": "AI agent that proposes vault moves for a guarded Bitcoin vault on Tachi Signet; every move is enforced on-chain by the GuardedVault contract. Built for ETHGlobal Agentic Markets.",
  "image": "https://btcvaultguardian.pages.dev/og.png",
  "services": [
    { "name": "web", "endpoint": "https://btcvaultguardian.pages.dev/" },
    { "name": "ENS", "endpoint": "btcvaultguardian.eth", "version": "v1" },
    { "name": "github", "endpoint": "https://github.com/clairelyai/btc-vault-guardian" }
  ],
  "x402Support": false,
  "active": true,
  "registrations": [
    {
      "agentId": 0,
      "agentRegistry": "eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e"
    }
  ],
  "supportedTrust": ["reputation"]
}
```

Notes: replace `"agentId": 0` with the real minted id after Step 1 (two-phase pattern — mint first with `registrations: []` or a placeholder, then patch and call `setAgentURI`). `image` is optional; drop it or point it at a real asset if none exists. Add an `MCP` service entry only if the public MCP server (Workstream B) ships. `agentWallet` in the file is not required — the on-chain `agentWallet` metadata is set by `register()` to the owner wallet.

## 5. The exact `agent.registry` value

**There is no entry yet, so no exact value exists yet. Do not write anything into `agent.registry` (or any registry-link record) until the mint in §3 Step 1 returns an agentId.**

Two records are relevant — do not confuse them:

1. **The standard ENSIP-25 link (use this).** Text-record **key** (Sepolia ERC-7930 encoding of the Identity Registry, computed and verified — see §7):
   `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][<agentId>]`
   **Value:** `1`
   This is the record the ENS App "Agents" section reads. The `<agentId>` is the only unknown; everything else is fixed and verified.

2. **A text record literally named `agent.registry` (project-local convention, NOT an ENS standard).** If the coordinator's mapping report defines `agent.registry` as a custom text record, the honest value to put there once registered is the agent's global identifier:
   `eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e:<agentId>`
   with `<agentId>` replaced by the real minted number. Flag: no ENS spec defines a record called `agent.registry`; the ENS-native mechanism is (1) above. If the mapping report meant (1), use (1) and ignore this item.

## 6. Conflicting / superseded addresses (why the vanity addresses win)

- An older deployment is documented in stale DeepWiki mirrors of `erc-8004/erc-8004-contracts` (last updated ~409 days ago): Sepolia Identity `0x8004a6090Cd10A7288092483047B097295Fb8847`, Reputation `0x8004B8FD1A363aa02fDC07635C0c5F94f6Af5B7E`, Validation `0x8004CB39f29c09145F24Ad9dDe2A108C1A2cdfC5`. The old Identity address still has code on Sepolia (verified above) and answers `name() = AgentIdentity`.
- The current canonical deployment (CREATE2 vanity addresses, UUPS proxies, implementation `0x7274e874…9c02` v2.0.0, deployed 2026-01-29 per the standard's history) is what the official repo README, EIP-8004 ecosystem docs, Celo docs, Pinata docs, SKALE docs, Quicknode explorer, Altana docs, Solidus, ChaosChain docs, and multiple independent integrations all list for Sepolia — and it is the one I verified live on-chain (§2), including the implementation address independently verified by AgentFi (2026-10-07). Use the §1 addresses, not the old ones.
- Unrelated third-party deployments also exist on Sepolia (ChaosChain reference implementation: Identity `0xf66e7CBdAE1Cb710fee7732E4e1f173624e137A7`; Aegis: Identity `0x9F388Dcf2B37c2384EbF8A79f58861ca8c8Dcd14`). They are not the canonical registry; ignore them.

## 7. ERC-7930 encoding for Sepolia (how the ENSIP-25 key was computed)

ERC-7930 layout: `Version (2 bytes, 0x0001) | ChainType (2 bytes, 0x0000 = EIP-155) | ChainReferenceLength (1 byte) | ChainReference (chain ID, minimal big-endian) | AddressLength (1 byte, 0x14 = 20) | Address (20 bytes)`.

- Sanity check against the published mainnet example (ENSIP-25): encoder output for chain 1 + `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` = `0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432` — **exact match** with the ENSIP-25 spec.
- Sepolia: chain ID 11155111 = `0xAA36A7` (3 bytes) → `0x0001` + `0x0000` + `0x03` + `aa36a7` + `0x14` + `8004a818bfb912233c491871b3d84c89a494bd9e` = **`0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e`**.

## 8. ENS-side linkage (ENSIP-25) — what exists

- **ENSIP-25** ("Verifiable AI Agent Identity with ENS", published 2026-03-04, https://docs.ens.domains/ensip/25) is the official ENS mechanism: a text record `agent-registration[<ERC-7930 registry address>][<agentId>]` with any non-empty value (conventionally `"1"`). No new contracts or resolver upgrades needed; it works with the existing resolver (`0xCDe326fE64F0435D351e5B23E8e341Ed10601958` on this name). Verification is a single resolver lookup.
- **ENS App "Agents" section** (support.ens.domains, updated 2026-11-23): shows AI agents linked to a name, with Registry + Agent ID per card. Caveat: the App names only the main registry (`8004.eth` on Ethereum mainnet); other registries show as a short address. A Sepolia registry entry on a Sepolia name will therefore display as a short address at best — the link is still real and verifiable via the resolver, but do not expect a pretty named card in the App.
- **ENS Metadata agent schema** (docs.ensmetadata.app): a complementary, registry-free way to publish agent info as ENS text records (`name`, `description`, `avatar`, `agent-uri`, `agent-wallet`, `x402-support`). `agent-uri` can point at the ERC-8004 registration file. This is optional garnish, not a substitute for the ENSIP-25 record.
- **EAC (ENS Agent Control / agent permissions)** is a separate workstream (delegation/authorization), not needed for this registry link. ENSIP-25 linkage does not require EAC, a primary name, or any subname change. The existing subnames (`agent.`, `strategy.`) are untouched by this work.
- The ENS name itself is on **Sepolia**, so the text record must be set on Sepolia (ENS App switched to Sepolia network, or direct `setText` on the Sepolia resolver). A mainnet ENS record would not link to a Sepolia registry entry.

## 9. Costs and risks

- **Cost:** no protocol fee (`register` and `setAgentURI` are `nonpayable`). Only Sepolia gas for 3 transactions (mint, `setAgentURI`, ENS text record) — Sepolia test ETH only, zero real money. The ENS text-record update is a normal Sepolia transaction, not a renewal.
- **Permanence / publicity:** the minted NFT is a public, permanent on-chain record: agent name, description, endpoints, and owner wallet are visible to anyone (via the registry, `tokenURI`, 8004scan, and the ENS text record). The NFT is transferable — transferring it transfers agent ownership and clears `agentWallet`. There is no "delete agent" function; the closest to removal is `setAgentURI` to an empty/inactive file and removing the ENS text record.
- **Upgradeability:** the registries are UUPS proxies owned by `0x547289319C3e6aedB179C0b8e8aF0B5ACd062603`; the implementation could be upgraded by that owner. This is the standard's design, not something this project controls.
- **Draft standard:** ERC-8004 is still Draft status; addresses and spec details have changed before (§6). The entry remains valid on the deployed contracts regardless.
- **Timing vs. submission:** registration + ENS link is ~30–60 minutes of owner clicking once `agent.json` is ready, but it is NOT on the critical path for tonight's video/submission (deadline Dec 6 20:00 MYT target, Dec 7 01:00 MYT hard cutoff). If time runs short, submit without it and do the registry link afterwards — the demo video and ETHGlobal form do not require it. Do not let this block the submission.
- **What NOT to do:** do not register on mainnet (real money, against the testnet-only policy); do not use the old/superseded Sepolia addresses (§6); do not fabricate an agentId before minting; do not set the ENS record before the mint confirms.

## 10. Sources

- EIP-8004 (official spec): https://eips.ethereum.org/EIPS/eip-8004
- ERC-8004 contracts repo: https://github.com/erc-8004/erc-8004-contracts
- ERC-8004 official site / explorer docs: https://www.8004.org ; https://erc-8004.quicknode.com/tutorials/register-agent
- Celo docs — ERC-8004 Agent Trust Protocol (deployments table): https://docs.celo.org/build/agents/8004
- Pinata docs — ERC-8004 quickstart (Sepolia addresses): https://docs.pinata.cloud/tools/erc-8004/quickstart
- SKALE docs — Start with ERC-8004 (Sepolia addresses): https://docs.skale.space/get-started/agentic-builders/start-with-erc-8004
- ENSIP-25 (official spec): https://docs.ens.domains/ensip/25
- ENSIP-25 announcement (ENS blog, 2026-03-04): https://ens.domains/blog/post/ensip-25
- ENS support — "What is the Agents section on an ENS profile?": https://support.ens.domains/en/articles/16594914-what-is-the-agents-section-on-an-ens-profile
- ERC-7930 Interoperable Addresses: https://eips.ethereum.org/EIPS/eip-7930
- ENS Metadata — AI Agents guide: https://docs.ensmetadata.app/guides/agents
- Altana docs — ERC-8004 agent identity (nonpayable, two-phase pattern): https://docs.altana.network/sdk/erc8004
- AgentFi ERC-8004 integration doc (independent on-chain verification of implementation `0x7274e874…9c02` v2.0.0, selectors): https://github.com/felippeyann/agentfi/blob/HEAD/docs/architecture/erc-8004-integration.md
- Solidus — "How to verify our ERC-8004 agent passport yourself": https://agents.solidus.network/learn/verify-the-agent-passport
- Stack ERC-8004 registration skill / wizard: https://github.com/dorucioclea/stack/blob/HEAD/StackApp/public/.well-known/agent-skills/erc8004-registration/SKILL.md ; https://stack.perkos.xyz/agents/register
- On-chain verification: Sepolia RPC `https://ethereum-sepolia-rpc.publicnode.com`, ethers v6, 2026-12-06 (see §2 table). No Etherscan API key was used; Etherscan verification status of the Sepolia proxy was not directly confirmed — confirm the Write Contract tab is present at click time, else use the Remix fallback (§3).

## 11. Open items for the coordinator

- [ ] `agent.json` still to be written/deployed (template §4) — needs the real `agentId` after mint; image URL is a placeholder.
- [ ] Owner (Claire, OKX Wallet `0x5B1E53ae…`) must execute §3 Steps 1–4 in her browser — no agent can do this.
- [ ] After mint: fill in the real `agentId` here and in the ENS text record; report the agentId + tx hash back so the coordinator can close mapping-report gap E5.
- [ ] Decide whether to also set the `agent.registry` custom text record (§5 item 2) or rely on the ENSIP-25 record alone — recommend ENSIP-25 alone unless the mapping report requires the literal key.
- [ ] Optional: `setAgentWallet` to the agent wallet `0x707c46b9…` (needs EIP-712 signature from that wallet) — only if the coordinator wants it.
