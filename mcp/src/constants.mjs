// Verified facts about BTC Vault Guardian — all values below were confirmed
// on-chain / in the repo on 2026-12-06. Nothing here is a secret: every
// address, tx hash and record below is already public (on-chain or in the
// public GitHub repo). No private key, no API key, no mainnet value anywhere.
//
// Tachi Signet (chain id 0x54434849 — the ASCII bytes of "TCHI"):
//   TestUSD token  0x7a35f5a2fec094ec866787577512451a0318c2ef (18 decimals)
//   GuardedVault   0x3e5683a272f482f17e2f28b9cb8963190924c488
//   agent wallet   0x707c46b9573b50bb6508af7abea4babf3d9c0af5
//   RPC (read-only REST) https://rpc-signet.tachibtc.com/tachi_evmCall
//   Explorer       https://signet.tachibtcscan.com
// ENS (Sepolia, chain id 11155111):
//   btcvaultguardian.eth, resolver 0xCDe326fE64F0435D351e5B23E8e341Ed10601958
//   subnames agent. / strategy. both -> 0x707c46b9573b50bb6508af7abea4babf3d9c0af5
//   Universal Resolver 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe

export const TACHI = {
  name: "Tachi Signet",
  chainIdHex: "0x54434849",
  rpcRest: "https://rpc-signet.tachibtc.com/tachi_evmCall",
  explorer: "https://signet.tachibtcscan.com",
  txUrl: (hash) => `https://signet.tachibtcscan.com/tx/${hash}`,
  addressUrl: (addr) => `https://signet.tachibtcscan.com/address/${addr}`,
  token: "0x7a35f5a2fec094ec866787577512451a0318c2ef",
  tokenSymbol: "TestUSD",
  tokenDecimals: 18,
  vault: "0x3e5683a272f482f17e2f28b9cb8963190924c488",
  agent: "0x707c46b9573b50bb6508af7abea4babf3d9c0af5",
  // A read-only `from` for evmCall simulations (the agent wallet; no signing).
  evmCallFrom: "0x707c46b9573b50bb6508af7abea4babf3d9c0af5",
};

export const SEPOLIA = {
  name: "Sepolia",
  chainId: 11155111,
  // rpc.sepolia.org was in the project's original list but returns HTTP 404
  // (verified 2026-12-06), so it is not listed here.
  rpcs: [
    "https://ethereum-sepolia-rpc.publicnode.com",
    "https://rpc.sepolia.ethpandaops.io",
  ],
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
  ensName: "btcvaultguardian.eth",
  resolver: "0xCDe326fE64F0435D351e5B23E8e341Ed10601958",
  agentAddress: "0x707c46b9573b50bb6508af7abea4babf3d9c0af5",
  subnames: [
    { label: "agent", subname: "agent.btcvaultguardian.eth", role: "agent — proposes moves, runs OpenAI" },
    { label: "strategy", subname: "strategy.btcvaultguardian.eth", role: "strategy wallet — whitelisted vault destination" },
  ],
  textRecordKeys: [
    "description", "url", "vault", "vault.chain", "guardrail.maxBps",
    "guardrail.cap", "agent.model", "agent.network", "agent.interface",
    "agent.contact", "agent.accounts", "agent.payment",
    "agent.registry", "agent.lastDecision",
  ],
};

export const GUARDRAILS = {
  maxBps: 1000,
  maxSingleMove: "10% of the vault balance per call",
  whitelistOnly: true,
  agentOnlyExecute: true,
  // Rejection reason codes from GuardedVault.sol. A violation does NOT
  // revert and moves NO funds: execute() emits Rejected and returns false.
  reasonCodes: {
    1: "REASON_ZERO_AMOUNT — amount is zero",
    2: "REASON_NOT_WHITELISTED — destination is not whitelisted",
    3: "REASON_OVER_SINGLE_CAP — amount exceeds 10% of vault balance",
    4: "REASON_INSUFFICIENT_BALANCE — amount exceeds vault balance",
  },
  model: "gpt-4.1-mini",
  repo: "https://github.com/clairelyai/btc-vault-guardian",
  liveDemo: "https://btcvaultguardian.pages.dev",
};

// Demo decisions recorded on Tachi Signet, 2026-12-05 (verified tx hashes
// from the project task brief). Amounts are TestUSD (18 decimals).
export const DEMO_DECISIONS = [
  {
    id: "A-live",
    scenario: "A — live, EXECUTED",
    decision: "Move 38,689 TestUSD to the whitelisted strategy wallet",
    amountTestUSD: 38689,
    outcome: "EXECUTED — within the 10% single-move cap, whitelisted destination",
    txHash: "02a34c07d0bc02b8f870ed463e868de5ae0cf939d15bc8b800249c836860ec",
  },
  {
    id: "B-live",
    scenario: "B — live, REJECTED code 3",
    decision: "Move an amount over the 10% single-move cap",
    amountTestUSD: null,
    outcome: "REJECTED with reason code 3 (REASON_OVER_SINGLE_CAP) — no funds moved",
    txHash: "2a1e2e683bd43167df63b9f930f41879cbaf54cf1d4cd0b8a57054607ef6b0e1",
  },
  {
    id: "B2-mock",
    scenario: "B2 — mock, REJECTED code 2",
    decision: "Move 36,754.65 TestUSD to 0x000000000000000000000000000000000000dEaD (not whitelisted)",
    amountTestUSD: 36754.65,
    outcome: "REJECTED with reason code 2 (REASON_NOT_WHITELISTED) — no funds moved",
    txHash: "8d9a65f5b810827612a5d61af5b2cbd87e8429602ce76b4f1b0947a4ed79b18",
  },
];

export function demoDecisionWithLinks(d) {
  return { ...d, explorerUrl: TACHI.txUrl(d.txHash) };
}
