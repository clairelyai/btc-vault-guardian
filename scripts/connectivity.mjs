// Connectivity checks for Tachi Signet — read-only, sends nothing.
// Verifies: RPC health, chain status, and a read-only evmCall against the
// Counter contract from the official Tachi docs
// (0x44569176fb95c275d3f7334327f12c9c795fe850).
// Run: node scripts/connectivity.mjs
// Writes results to scripts/connectivity-result.json
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { encodeFunctionData, decodeFunctionResult } from "viem";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RPC_URL = "https://rpc-signet.tachibtc.com";
const EXPLORER = "https://signet.tachibtcscan.com";
const COUNTER = "0x44569176fb95c275d3f7334327f12c9c795fe850";
const COUNTER_ABI = [
  { name: "count", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { name: "increment", type: "function", stateMutability: "nonpayable", inputs: [], outputs: [] },
];

const results = { checkedAt: new Date().toISOString(), rpc: RPC_URL, explorer: EXPLORER, checks: {} };

async function main() {
  const client = new TachiClient({ baseUrl: RPC_URL, timeoutMs: 120000 }); // evmCall can take ~60s on signet; SDK default 30s is too short

  // 1. health
  try {
    const health = await client.getHealth();
    results.checks.health = { ok: true, value: health };
    console.log("health:", JSON.stringify(health));
  } catch (e) {
    results.checks.health = { ok: false, error: e.message };
    console.log("health: FAILED —", e.message);
  }

  // 2. status / height
  try {
    const status = await client.getStatus();
    const height =
      status?.result?.sync_info?.latest_block_height ??
      status?.sync_info?.latest_block_height ??
      null;
    results.checks.status = { ok: true, height, raw: status };
    console.log("status: latest block height =", height);
  } catch (e) {
    results.checks.status = { ok: false, error: e.message };
    console.log("status: FAILED —", e.message);
  }

  // 3. read-only evmCall: Counter.count()
  // NOTE (2026-12-03): signet evmCall latency from the sandbox is erratic —
  // observed 441ms, ~59s, one 30s timeout and one fetch failure across 4
  // attempts. The endpoint works; retry with a long timeout.
  let count = null;
  let countError = null;
  for (let attempt = 1; attempt <= 3 && count === null; attempt++) {
    try {
      const data = encodeFunctionData({ abi: COUNTER_ABI, functionName: "count" });
      const res = await client.evmCall({ to: COUNTER, data });
      if (res.status !== 1) throw new Error(`evmCall status ${res.status}: ${res.error || "no error text"}`);
      // viem decodeFunctionResult returns the single uint256 directly (a bigint), not an array.
      count = decodeFunctionResult({ abi: COUNTER_ABI, functionName: "count", data: res.return_data });
      console.log(`Counter.count() @ ${COUNTER} = ${count} (attempt ${attempt})  (explorer: ${EXPLORER}/address/${COUNTER})`);
    } catch (e) {
      countError = e.message;
      console.log(`Counter evmCall attempt ${attempt}: FAILED — ${e.message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  if (count !== null) {
    results.checks.counterCount = { ok: true, contract: COUNTER, count: count.toString() };
  } else {
    results.checks.counterCount = { ok: false, error: countError };
  }

  // 4. getEvmCode — is there actually code at the Counter address?
  try {
    const code = await client.getEvmCode(COUNTER);
    const size = code?.code ? (code.code.length - 2) / 2 : code?.length ? (code.length - 2) / 2 : 0;
    results.checks.counterCode = { ok: true, bytes: size };
    console.log(`Counter runtime bytecode: ${size} bytes`);
  } catch (e) {
    results.checks.counterCode = { ok: false, error: e.message };
    console.log("getEvmCode: FAILED —", e.message);
  }

  // 5. faucet status (public, read-only) — is the faucet funded?
  try {
    const r = await fetch("https://faucet.tachibtc.com/api/signet/faucet-status", {
      signal: AbortSignal.timeout(20000),
    });
    const j = await r.json();
    results.checks.faucet = {
      ok: r.ok,
      http: r.status,
      balanceSats: j.balanceSats,
      spendableSats: j.spendableSats,
      degraded: j.degraded,
      dryRun: j.dryRun,
      windowHours: j.windowHours,
      caps: j.caps,
      height: j.height,
    };
    console.log(
      `faucet: HTTP ${r.status}, balance ${j.balanceSats} sats, spendable ${j.spendableSats}, degraded=${j.degraded}, caps=${JSON.stringify(j.caps)}`
    );
  } catch (e) {
    results.checks.faucet = { ok: false, error: e.message };
    console.log("faucet status: FAILED —", e.message);
  }

  const allOk = Object.values(results.checks).every((c) => c.ok);
  results.allOk = allOk;
  writeFileSync(path.join(__dirname, "connectivity-result.json"), JSON.stringify(results, null, 2));
  console.log(allOk ? "\nALL CONNECTIVITY CHECKS PASSED" : "\nSOME CHECKS FAILED — see above");
  process.exit(allOk ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
