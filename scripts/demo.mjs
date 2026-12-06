// Demo runner — scenario A (pass) then B (over-cap reject) then B2 (non-whitelist reject).
//   node scripts/demo.mjs               # local ganache, mock proposals (default; no keys, no network)
//   node scripts/demo.mjs --signet      # against deployments/signet.json (needs funded TACHI_PRIVATE_KEY)
//   node scripts/demo.mjs --live        # real OpenAI proposals (needs OPENAI_API_KEY; sandbox cannot reach OpenAI — run on a Mac)
// Saves a timestamped run log to demo/run-log-<YYYY-MM-DD-HHmm>.md and, for
// Signet runs, records the demo tx hashes into deployments/signet.json.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { ethers } from "ethers";
import { runAgent, bootLocalChain } from "../agent/agent.mjs";
import { ROOT, loadEnv, TX_URL, ADDR_URL } from "../lib/tachi.mjs";

const args = process.argv.slice(2);
const target = args.includes("--signet") ? "signet" : "local";
const mode = args.includes("--live") ? "live" : "mock";
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, (c) => (c === "T" ? "-" : ""));
const fmt = (n) => ethers.formatUnits(BigInt(n), 18);

async function main() {
  loadEnv();
  console.log(`== BTC Vault Guardian demo — ${mode} proposals on ${target} ==`);
  const lines = [];
  const log = (...s) => {
    console.log(...s);
    lines.push(s.join(" "));
  };
  log(`# BTC Vault Guardian — demo run ${new Date().toISOString()}`);
  log(``);
  log(`- Mode: ${mode} proposals (${mode === "mock" ? "deterministic [TEST-ONLY] mock feed, no OpenAI call" : "live OpenAI"})`);
  log(`- Target: ${target}`);
  log(``);

  let shared = null;
  if (target === "local") {
    shared = await bootLocalChain();
    log(`- Local chain: ganache (TCHI chain id 0x54434849, Shanghai build — see README for the Cancun note)`);
    log(`- TestUSD: ${shared.tokenAddr}`);
    log(`- GuardedVault: ${shared.vaultAddr} (cap 10% per move, recipient whitelisted)`);
    log(`- Recipient: ${shared.recipient} | Stranger: ${shared.stranger}`);
    log(``);
  } else {
    const depPath = path.join(ROOT, "deployments", "signet.json");
    if (!existsSync(depPath)) throw new Error("deployments/signet.json not found — run node scripts/deploy-signet.mjs first");
    const dep = JSON.parse(readFileSync(depPath, "utf8"));
    log(`- TestUSD: ${dep.token} (${ADDR_URL(dep.token)})`);
    log(`- GuardedVault: ${dep.vault} (${ADDR_URL(dep.vault)})`);
    log(`- Agent: ${dep.agent} | Recipient: ${dep.recipient}`);
    log(``);
  }

  const results = {};
  const expectations = { A: { passed: true }, B: { passed: false, reasonCode: 3 }, B2: { passed: false, reasonCode: 2 } };
  let ok = true;

  for (const scenario of ["A", "B", "B2"]) {
    const base = { scenario, mode, target };
    const opts =
      target === "local"
        ? { ...base, provider: shared.provider, agentSigner: shared.agent, vault: shared.vaultAddr, token: shared.tokenAddr, recipient: shared.recipient, stranger: shared.stranger }
        : { ...base };
    const r = await runAgent(opts);
    results[scenario] = r;
    const exp = expectations[scenario];
    const good = r.receiptStatus === 1 && r.passed === exp.passed && (exp.reasonCode === undefined || r.reasonCode === exp.reasonCode);
    if (!good) ok = false;
    log(`## Scenario ${scenario} — ${good ? "OK" : "MISMATCH (expected " + JSON.stringify(exp) + ")"}`);
    log(`- Proposal: ${fmt(r.proposal.amount)} TestUSD -> ${r.proposal.to}`);
    log(`- Reason: ${r.proposal.reason}`);
    log(`- Tx: ${r.txHash}${r.explorerUrl ? ` (${r.explorerUrl})` : " (local dry run — no Signet tx)"}`);
    log(`- Receipt status: ${r.receiptStatus} | Gas: ${r.gasUsed} (limit 1,000,000)`);
    log(`- Outcome: ${r.passed ? "PASSED (Executed)" : `REJECTED (reason code ${r.reasonCode})`}`);
    log(`- Vault balance: ${fmt(r.vaultBalanceBefore)} -> ${fmt(r.vaultBalanceAfter ?? r.vaultBalanceBefore)} TestUSD`);
    log(``);
  }

  if (target === "local") {
    // Final balance check: vault started 1,000,000; A moved 5% (50,000) out.
    const finalBal = await shared.vault.vaultBalance();
    const expected = ethers.parseUnits("950000", 18);
    const balOk = finalBal === expected;
    if (!balOk) ok = false;
    log(`Final vault balance: ${fmt(finalBal)} TestUSD (expected 950,000 — only scenario A moved funds) — ${balOk ? "OK" : "MISMATCH"}`);
    await shared.gp.disconnect();
  } else {
    const depPath = path.join(ROOT, "deployments", "signet.json");
    const dep = JSON.parse(readFileSync(depPath, "utf8"));
    dep.demoTxs = {
      scenarioA: results.A.explorerUrl,
      scenarioB: results.B.explorerUrl,
      scenarioB2: results.B2.explorerUrl,
    };
    dep.demoRunAt = new Date().toISOString();
    writeFileSync(depPath, JSON.stringify(dep, null, 2));
    log(`Demo tx links saved to deployments/signet.json`);
  }

  log(``);
  log(ok ? `## RESULT: ALL DEMO EXPECTATIONS MET` : `## RESULT: MISMATCH — see above`);
  const outDir = path.join(ROOT, "demo");
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `run-log-${stamp}.md`);
  writeFileSync(outPath, lines.join("\n") + "\n");
  console.log(`\nRun log saved to ${outPath}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error("DEMO FAILED:", e.message);
  process.exit(1);
});
