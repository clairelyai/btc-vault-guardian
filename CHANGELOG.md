# Changelog

## 2026-12-06 — Post-submission: ENS ↔ ERC-8004 link completed
- ENS name `btcvaultguardian.eth` now carries `agent.registry` and the ENSIP-25 `agent-registration` record for agent 11999 ([tx](https://sepolia.etherscan.io/tx/0x59eb09e5b6693d93fd24e86bdf52661d424883c6957a8fc7c2556e709f294196)).
- `tokenURI(11999)` set to the registration file https://btcvaultguardian.pages.dev/agent.json ([tx](https://sepolia.etherscan.io/tx/0xf9d63c39e3683a280cbf34a7e67b84e59235aa6baae85c535c683c98f46e22cb)).
- Repo rebuilt with a clean README; Cloudflare account email removed from docs.

## 2026-12-06 — Submitted to ETHGlobal Agentic Markets (Partner Prizes: Tachi + ENS)
- Demo video (2:07, 1080p) uploaded; project submitted, checklist 6 of 6.
- ERC-8004 agent 11999 minted ([tx](https://sepolia.etherscan.io/tx/0x32115118caf9a6dfbfe40a10793128bd458d73add08eefc614b837d99b96d177)); EAC grant for `agent.lastDecision` completed ([tx](https://sepolia.etherscan.io/tx/0xae912e0969e44f929d36fc44df9999b2eaaad9bc836b0d0f69ad54b8e804934a)); public read-only MCP server live at https://btc-vault-guardian-mcp.pages.dev/mcp.
- `btcvaultguardian.eth` registered on Sepolia (1 year, to 2027-12-06); subnames `agent.` and `strategy.` created; `agent.lastDecision` published with the Dec 5 live A decision.

## 2026-12-05 — Live demo recorded
- A executed 38,689 TestUSD ([tx](https://signet.tachibtcscan.com/tx/0x02a34c07d0bc02b8f870ed463e868de5ae0cf939d15bc8b800249c836860ec)); B live rejected code 3 ([tx](https://signet.tachibtcscan.com/tx/0x2a1e2e683bd43167df63b9f930f41879cbaf54cf1d4cd0b8a57054607ef6b0e1)); B2 mock rejected code 2 ([tx](https://signet.tachibtcscan.com/tx/0x8d9a65f5b810827612a5d61af5b2cbd87e8429602ce76b4f1b0947a4ed79b18)). Vault balance 735,093 TestUSD after the demo.

## 2026-12-03 — First build
- GuardedVault + TestUSD deployed on Tachi Signet; agent proposes, contract decides; dashboard live at https://btcvaultguardian.pages.dev.
