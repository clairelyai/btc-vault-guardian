// Agent-side writer for the ENS text record `agent.lastDecision`.
//
// What this is: after an agent run, the agent writes a one-line summary of
// its latest decision (scenario, outcome, amount, tx) into the text record
// `agent.lastDecision` on its own ENS name (btcvaultguardian.eth, Sepolia).
// That is the ONLY record the agent may write: the owner delegates exactly
// this one key via the EAC grant (grantSetterRoles on the Permissioned
// Resolver — see ENS-REGISTRATION.md step 5 and docs/eac-writer-notes.md).
// Any other key reverts on-chain with EACUnauthorizedAccountRoles, and this
// code never attempts one.
//
// Safety rules (do not weaken them):
//   - TESTNET ONLY: Sepolia (chainId 11155111). The code refuses any other
//     chain. No mainnet, no real money.
//   - The agent key comes from env vars ONLY (ENS_AGENT_PRIVATE_KEY, or the
//     existing TACHI_PRIVATE_KEY — same wallet). It is NEVER written to a
//     file, NEVER logged, and NEVER committed (.env is gitignored).
//   - The signer address MUST match the address the ENS name resolves to.
//     If the key in .env belongs to a different wallet, the writer refuses
//     to send anything (clean error, exit code 2). This is the normal
//     sandbox state: the sandbox .env key is a different wallet.
//   - Before sending, the write is simulated with eth_call from the agent
//     address. If the EAC grant is missing, the simulation reverts and the
//     script aborts WITHOUT sending (and without spending gas).
//   - A write never fails an agent run: the wiring in agent/agent.mjs
//     catches every error, logs a warning, and the run result records
//     what happened.
//   - Local runs never write: only target === "signet" writes, and only
//     when ENS_WRITE_LAST_DECISION=1. A local ganache decision is not a
//     real decision and must not pollute the on-chain record.
//
// Env (.env, never committed):
//   ENS_AGENT_PRIVATE_KEY   agent wallet key (preferred). 64 hex chars.
//   TACHI_PRIVATE_KEY       fallback — same wallet as the Tachi agent.
//   ENS_NAME                default btcvaultguardian.eth
//   ENS_AGENT_ADDRESS       expected agent address; if set, the signer
//                           must match it (fail closed on mismatch).
//   ENS_RPC_URL             Sepolia RPC override.
//   ENS_WRITE_LAST_DECISION=1  opt-in: agent/agent.mjs writes after a
//                           signet run. Default off.
import { ethers } from "ethers";
import {
  SEPOLIA_CHAIN_ID,
  getSepoliaProvider,
  resolveEnsAddress,
  getEnsText,
  encodeSetTextSetter,
  textKeyResource,
  EAC_DELEGATED_KEY,
  ROLE_SET_TEXT,
  DEFAULT_ENS_NAME,
} from "./ens.mjs";

export { EAC_DELEGATED_KEY, ROLE_SET_TEXT, encodeSetTextSetter, textKeyResource };

// Permissioned Resolver (ENSv2, Sepolia) — the resolver that serves
// btcvaultguardian.eth. Verified live 2026-12-06 via npm run ens:resolve.
export const DEFAULT_RESOLVER = "0xCDe326fE64F0435D351e5B23E8e341Ed10601958";
export const AGENT_ADDRESS = "0x707c46b9573b50bb6508af7abea4babf3d9c0af5";
export const SEPOLIA_ETHERSCAN_TX = (hash) => `https://sepolia.etherscan.io/tx/${hash}`;

const RESOLVER_ABI = ["function setText(bytes name, string key, string value)"];

// ---- value ---------------------------------------------------------------
// Compact JSON summary of one agent run. Kept short on purpose: a text
// record is a public log line, not a dump. Amounts are whole TestUSD.
export function buildLastDecisionValue(result) {
  const value = {
    ts: new Date().toISOString(),
    scenario: result.scenario,
    mode: result.mode,
    outcome: result.passed ? "Executed" : `Rejected:${result.reasonCode ?? "?"}`,
    amountTestUsd: result.proposal?.amount ? ethers.formatUnits(result.proposal.amount, 18) : null,
    to: result.proposal?.to ?? result.recipient ?? null,
    tx: result.txHash ?? null,
    vault: result.vault ?? null,
    network: "Tachi Signet",
  };
  return JSON.stringify(value);
}

// ---- calldata ------------------------------------------------------------
// setText calldata for a real write. The name is DNS-encoded (ENSIP-10);
// the grant-time setter in encodeSetTextSetter() uses name "0x" because
// only the selector and the key matter for the grant.
export function setTextCalldata(name, key, value) {
  const dnsName = ethers.dnsEncode(name);
  return new ethers.Interface(RESOLVER_ABI).encodeFunctionData("setText", [dnsName, key, value]);
}

// ---- key handling --------------------------------------------------------
// Returns { wallet, address, source } or throws a clean, key-free error.
// Never returns or logs the key itself.
export function getAgentSigner() {
  const raw = (process.env.ENS_AGENT_PRIVATE_KEY || process.env.TACHI_PRIVATE_KEY || "").trim();
  if (!raw) {
    const err = new Error(
      "no agent key: set ENS_AGENT_PRIVATE_KEY (preferred) or TACHI_PRIVATE_KEY in .env — the agent wallet key. The key is never printed or stored anywhere else."
    );
    err.code = "NO_AGENT_KEY";
    throw err;
  }
  let wallet;
  try {
    wallet = new ethers.Wallet(raw.startsWith("0x") ? raw : `0x${raw}`);
  } catch {
    const err = new Error("agent key is not a valid 64-hex private key — check ENS_AGENT_PRIVATE_KEY / TACHI_PRIVATE_KEY in .env");
    err.code = "BAD_AGENT_KEY";
    throw err;
  }
  const expected = (process.env.ENS_AGENT_ADDRESS || "").trim();
  if (expected && wallet.address.toLowerCase() !== expected.toLowerCase()) {
    const err = new Error(
      `agent key belongs to ${wallet.address}, not the expected agent ${expected} — refusing to sign. Set ENS_AGENT_PRIVATE_KEY to the key for ${expected}, or fix ENS_AGENT_ADDRESS.`
    );
    err.code = "KEY_ADDRESS_MISMATCH";
    throw err;
  }
  return { wallet, address: wallet.address, source: process.env.ENS_AGENT_PRIVATE_KEY ? "ENS_AGENT_PRIVATE_KEY" : "TACHI_PRIVATE_KEY" };
}

// ---- pre-flight ----------------------------------------------------------
// Read-only checks. `simulate` does an eth_call of the real setText from
// the agent address: it reverts while the EAC grant is missing, so a
// missing grant is caught here with zero gas spent. Returns a report;
// throws on anything that must stop a send (wrong chain, name points
// elsewhere, no funds, grant missing). `from` may be an address string
// (dry-run) instead of a signer.
export async function checkWriteReady(provider, { name, key = EAC_DELEGATED_KEY, value, from, resolverAddress }) {
  const resolver = resolverAddress || DEFAULT_RESOLVER;
  const report = { name, key, resolver, from, chainId: null, nameAddress: null, balanceEth: null, grantOk: null, grantError: null, calldata: null };
  const network = await provider.getNetwork();
  report.chainId = Number(network.chainId);
  if (report.chainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(`refusing: connected chain is ${report.chainId}, not Sepolia (${SEPOLIA_CHAIN_ID}) — testnet only`);
  }
  const resolved = await resolveEnsAddress(provider, name);
  report.nameAddress = resolved?.address ?? null;
  if (!resolved) throw new Error(`ENS name ${name} has no address record on Sepolia — register it and set its address first (see ENS-REGISTRATION.md)`);
  if (resolved.resolver && resolved.resolver.toLowerCase() !== resolver.toLowerCase()) {
    throw new Error(`ENS name ${name} uses resolver ${resolved.resolver}, not the expected ${resolver} — refusing to write to the wrong resolver`);
  }
  if (from && resolved.address.toLowerCase() !== from.toLowerCase()) {
    const err = new Error(
      `ENS name ${name} resolves to ${resolved.address}, not the signing wallet ${from} — refusing to write another wallet's record`
    );
    err.code = "KEY_ADDRESS_MISMATCH";
    throw err;
  }
  const balance = await provider.getBalance(from);
  report.balanceEth = ethers.formatEther(balance);
  // Simulation first (eth_call needs no balance): it tells us whether the
  // EAC grant is in place even before the wallet is funded.
  report.calldata = setTextCalldata(name, key, value);
  try {
    await provider.call({ from, to: resolver, data: report.calldata });
    report.grantOk = true;
  } catch (e) {
    report.grantOk = false;
    report.grantError = String(e.message ?? e).slice(0, 300);
    const err = new Error(
      `setText simulation reverted — the EAC grant is missing or wrong (resolver rejected the call from ${from}). The owner must run the grant step first (docs/eac-writer-notes.md): ${report.grantError}`
    );
    err.code = "GRANT_MISSING";
    err.report = report;
    throw err;
  }
  if (balance === 0n) {
    const err = new Error(
      `agent wallet ${from} has 0 Sepolia ETH — it cannot pay gas. The owner must send Sepolia ETH to ${from} first (0.01 ETH is ample for many writes; see docs/eac-writer-notes.md).`
    );
    err.code = "NO_FUNDS";
    err.report = report;
    throw err;
  }
  return report;
}

// ---- write ---------------------------------------------------------------
// Sends the setText tx and verifies the record afterwards by reading it
// back through the Universal Resolver. Returns { txHash, receipt, value,
// readBack, etherscanUrl }. Throws on revert / read-back mismatch.
export async function writeLastDecision(provider, { name, key = EAC_DELEGATED_KEY, value, signer, resolverAddress }) {
  const resolver = resolverAddress || DEFAULT_RESOLVER;
  const report = await checkWriteReady(provider, { name, key, value, from: signer.address, resolverAddress: resolver });
  const contract = new ethers.Contract(resolver, RESOLVER_ABI, signer);
  const dnsName = ethers.dnsEncode(name);
  let tx;
  try {
    tx = await contract.setText(dnsName, key, value);
  } catch (e) {
    const err = new Error(`setText tx failed to send: ${String(e.message ?? e).slice(0, 300)}`);
    err.code = "SEND_FAILED";
    throw err;
  }
  const receipt = await tx.wait();
  if (receipt.status !== 1) throw new Error(`setText tx ${tx.hash} reverted on-chain (status ${receipt.status})`);
  const readBack = await getEnsText(provider, name, key);
  if (readBack !== value) {
    throw new Error(`setText tx ${tx.hash} confirmed but read-back differs from what was written — expected ${JSON.stringify(value)}, got ${JSON.stringify(readBack)}`);
  }
  return { txHash: tx.hash, receipt, value, readBack, etherscanUrl: SEPOLIA_ETHERSCAN_TX(tx.hash), report };
}

// Convenience: provider + signer + write in one call (used by the CLI and
// by agent/agent.mjs). `value` must already be the final string.
export async function writeLastDecisionWithEnv({ name, key, value, rpcUrl }) {
  const ensName = name || process.env.ENS_NAME || DEFAULT_ENS_NAME;
  const { provider, rpc } = await getSepoliaProvider(rpcUrl || process.env.ENS_RPC_URL);
  const { wallet, source } = getAgentSigner();
  const signer = wallet.connect(provider);
  const out = await writeLastDecision(provider, { name: ensName, key, value, signer });
  return { ...out, rpc, keySource: source, name: ensName };
}
