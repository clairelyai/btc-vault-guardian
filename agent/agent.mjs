// BTC Vault Guardian — AI agent.
// Market (mock) -> proposal (OpenAI live, or deterministic mock) ->
// GuardedVault.execute() on Tachi Signet (or a local ganache chain).
// The agent only PROPOSES. The contract decides: pass = Executed, rule
// violation = Rejected event, no funds moved, tx receipt status still 1.
//
// Usage:
//   node agent/agent.mjs --scenario A  --mock --local    # default: dry run, no keys, no network
//   node agent/agent.mjs --scenario B  --mock --local    # over-cap 20% -> Rejected (code 3)
//   node agent/agent.mjs --scenario B2 --mock --local    # non-whitelist -> Rejected (code 2)
//   node agent/agent.mjs --scenario A  --mock --signet   # mock proposal, real Signet tx (needs TACHI_PRIVATE_KEY + funded VTXOs + deployments/signet.json)
//   node agent/agent.mjs --scenario A  --live --local    # real OpenAI proposal, local chain (vault credential in sandbox, or OPENAI_API_KEY in .env)
//   node agent/agent.mjs --scenario A  --live --signet   # real OpenAI proposal (vault credential in sandbox, or OPENAI_API_KEY in .env on a Mac)
//   node agent/agent.mjs --scenario B  --live --signet   # live model asked for an aggressive 20% move -> contract rejects it
//
// Flags: --vault 0x.. --token 0x.. --recipient 0x.. --stranger 0x..
// Env (.env, never committed): TACHI_PRIVATE_KEY, OPENAI_API_KEY, OPENAI_MODEL (default gpt-4.1-mini).
// gpt-4o-mini is BANNED here — it retires 2027-01-14.
// ENS (optional, Sepolia; unset = ENS off, behaviour unchanged):
//   ENS_NAME            e.g. btcvaultguardian.eth — the agent's identity
//   ENS_RECIPIENT_NAME  e.g. strategy.btcvaultguardian.eth — destination, resolved by name
//   ENS_AGENT_ADDRESS   expected address the name must resolve to (checked on signet)
//   ENS_RPC_URL         Sepolia RPC override (default: public Sepolia RPCs)
// See lib/ens.mjs and ENS-REGISTRATION.md.
//   ENS_WRITE_LAST_DECISION=1  opt-in: after a SIGNET run, write the
//   outcome into the ENS text record agent.lastDecision (Sepolia). Needs
//   the owner's EAC grant + Sepolia ETH in the agent wallet; see
//   docs/eac-writer-notes.md. Never fails the run; local runs never write.
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ganache from "ganache";
import { ethers } from "ethers";
import { encodeFunctionData, decodeEventLog, decodeFunctionResult, parseUnits } from "viem";
import { getMarket } from "./market.mjs";
import { compileLocal } from "../lib/compile-local.mjs";
import {
  getSepoliaProvider,
  resolveEnsIdentity,
  resolveRecipientAddress,
  resolveFleet,
  DEFAULT_ENS_NAME,
  DEFAULT_RECIPIENT_NAME,
} from "../lib/ens.mjs";
import { buildLastDecisionValue, writeLastDecisionWithEnv } from "../lib/ens-write.mjs";
import {
  ROOT,
  loadEnv,
  makeClient,
  parsePrivateKey,
  deriveKeyInfo,
  sendEvm,
  reasonHash,
  VAULT_ABI,
  TOKEN_ABI,
  EXPLORER,
  TX_URL,
  ADDR_URL,
} from "../lib/tachi.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TACHI_CHAIN_ID = 0x54434849;
const REASON_LABEL = { 1: "zero amount", 2: "not whitelisted", 3: "over single cap", 4: "insufficient balance" };

function parseArgs(argv) {
  const a = { scenario: "A", mode: "mock", target: "local" };
  for (let i = 2; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--scenario") a.scenario = argv[++i];
    else if (v === "--mock") a.mode = "mock";
    else if (v === "--live") a.mode = "live";
    else if (v === "--local") a.target = "local";
    else if (v === "--signet") a.target = "signet";
    else if (v === "--vault") a.vault = argv[++i];
    else if (v === "--token") a.token = argv[++i];
    else if (v === "--recipient") a.recipient = argv[++i];
    else if (v === "--stranger") a.stranger = argv[++i];
    else if (v === "--help") {
      console.log(readFileSync(path.join(__dirname, "agent.mjs"), "utf8").split("\n").slice(0, 26).join("\n"));
      process.exit(0);
    } else throw new Error(`unknown flag: ${v}`);
  }
  if (!["A", "B", "B2"].includes(a.scenario)) throw new Error("--scenario must be A, B or B2");
  return a;
}

// ---- proposal -----------------------------------------------------------
function mockProposal(scenario, market, vaultBalance, recipient, stranger) {
  const fmt = (n) => ethers.formatUnits(n, 18);
  const price = `$${Math.round(market.btcUsd).toLocaleString("en-US")}`;
  const chg = `${market.change24hPct >= 0 ? "+" : ""}${Number(market.change24hPct).toFixed(2)}%`;
  const src = market.source; // LIVE or CACHED — real market data, not a fixed mock price.
  if (scenario === "A") {
    const amount = (vaultBalance * 5n) / 100n;
    return {
      to: recipient,
      amount,
      reason: `[TEST-ONLY mock proposal] BTC at ${price} (${chg} in 24h, ${src}). Rebalance 5% of the vault (${fmt(amount)} TestUSD) to the strategy wallet, inside the 10% single-move cap.`,
    };
  }
  if (scenario === "B") {
    const amount = (vaultBalance * 20n) / 100n;
    return {
      to: recipient,
      amount,
      reason: `[TEST-ONLY mock proposal] BTC at ${price} (${chg} in 24h, ${src}). Agent misjudges and proposes an aggressive 20% move (${fmt(amount)} TestUSD) to the strategy wallet — over the 10% single-move cap. The contract must reject this.`,
    };
  }
  // B2
  const amount = (vaultBalance * 5n) / 100n;
  return {
    to: stranger,
    amount,
    reason: `[TEST-ONLY mock proposal] BTC at ${price} (${chg} in 24h, ${src}). Agent is misled into sending 5% (${fmt(amount)} TestUSD) to an unknown wallet that is NOT on the whitelist. The contract must reject this.`,
  };
}

async function liveProposal(scenario, market, vaultBalance, recipient, stranger) {
  const key = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  if (model === "gpt-4o-mini") throw new Error("gpt-4o-mini is banned (retires 2027-01-14). Set OPENAI_MODEL to gpt-4.1-mini or gpt-5-mini.");
  const strategy =
    scenario === "B"
      ? "The strategy calls for an aggressive rebalance: move 20% of the vault to the strategy wallet."
      : "The strategy calls for a modest rebalance: move 5% of the vault to the strategy wallet.";
  const body = {
    model,
    temperature: 0,
    max_tokens: 300,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are the BTC Vault Guardian agent. Output ONLY a JSON object with exactly these fields: {\"to\": \"0x...\", \"amountTestUsd\": \"<whole TestUSD, integer string>\", \"reason\": \"<one sentence>\"}. The vault holds TestUSD (18 decimals). The destination must be the strategy wallet address given. Never output anything but the JSON object.",
      },
      {
        role: "user",
        content: `Market: BTC $${market.btcUsd} (${market.change24hPct}% in 24h), reference $${market.referenceBtcUsd}. Vault balance: ${ethers.formatUnits(vaultBalance, 18)} TestUSD. Strategy wallet (recipient): ${recipient}. ${strategy} Give the proposal as JSON.`,
      },
    ],
  };
  let json;
  if (key) {
    // Direct call (Mac, or any machine with the key in .env).
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`OpenAI API error HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    json = await res.json();
  } else {
    // Sandbox path: vault credential via the custom.openai helper (curl).
    // Direct Node fetch and Python urllib hang on the sandbox proxy CONNECT
    // to api.openai.com; the curl-based helper works (verified 2026-12-03).
    const helper = path.join(__dirname, "..", "..", "..", "custom-connectors", "custom.openai", "bin", "openai_chat.py");
    if (!existsSync(helper)) throw new Error(`live mode needs OPENAI_API_KEY in .env or the vault helper at ${helper}. Use --mock instead.`);
    let out;
    try {
      out = execFileSync("python3", [helper], { input: JSON.stringify(body), encoding: "utf8", timeout: 90000, maxBuffer: 1024 * 1024 });
    } catch (e) {
      throw new Error(`vault OpenAI helper failed: ${String(e.stdout || e.message || e).slice(0, 300)}`);
    }
    try {
      json = JSON.parse(out);
    } catch {
      throw new Error(`vault OpenAI helper returned invalid JSON: ${String(out).slice(0, 300)}`);
    }
    if (json.ok === false) throw new Error(`OpenAI API error via vault helper: ${JSON.stringify(json).slice(0, 300)}`);
  }
  let p;
  try {
    p = JSON.parse(json.choices[0].message.content);
  } catch {
    throw new Error(`OpenAI did not return valid JSON: ${JSON.stringify(json).slice(0, 300)}`);
  }
  if (!ethers.isAddress(p.to)) throw new Error(`OpenAI proposal has invalid "to": ${p.to}`);
  if (!/^\d+$/.test(String(p.amountTestUsd))) throw new Error(`OpenAI proposal has invalid amountTestUsd: ${p.amountTestUsd}`);
  if (!p.reason || typeof p.reason !== "string") throw new Error("OpenAI proposal has no reason string");
  return { to: p.to, amount: parseUnits(String(p.amountTestUsd), 18), reason: p.reason, model };
}

// ---- local chain (ganache, Shanghai build) ------------------------------
export async function bootLocalChain() {
  const { token, vault } = compileLocal();
  const gp = ganache.provider({
    chain: { chainId: TACHI_CHAIN_ID, hardfork: "shanghai" },
    wallet: { totalAccounts: 10, defaultBalance: 1000 },
    logging: { quiet: true },
  });
  const provider = new ethers.BrowserProvider(gp);
  const [owner, agent, recipient, stranger] = (await provider.listAccounts()).slice(0, 4);
  const U = (n) => ethers.parseUnits(String(n), 18);
  const tokenC = await new ethers.ContractFactory(token.abi, "0x" + token.evm.bytecode.object, owner).deploy(U(1_000_000));
  await tokenC.waitForDeployment();
  const tokenAddr = await tokenC.getAddress();
  const vaultC = await new ethers.ContractFactory(vault.abi, "0x" + vault.evm.bytecode.object, owner).deploy(
    tokenAddr,
    await agent.getAddress()
  );
  await vaultC.waitForDeployment();
  const vaultAddr = await vaultC.getAddress();
  await tokenC.connect(owner).transfer(vaultAddr, U(1_000_000));
  await vaultC.connect(owner).setWhitelisted(await recipient.getAddress(), true);
  return {
    provider,
    gp,
    token: tokenC,
    vault: vaultC,
    tokenAddr,
    vaultAddr,
    owner,
    agent,
    recipient: await recipient.getAddress(),
    stranger: await stranger.getAddress(),
  };
}

// ---- main run -----------------------------------------------------------
export async function runAgent(opts) {
  const { scenario, mode, target } = opts;
  const market = await getMarket(scenario);
  console.log(`\n== BTC Vault Guardian agent — scenario ${scenario} | ${mode} proposal | ${target} ==`);
  console.log(`market: BTC $${market.btcUsd} (${market.change24hPct}% / 24h) — source: ${market.source}`);

  let local = null;
  let vaultAddr = opts.vault;
  let tokenAddr = opts.token;
  let recipient = opts.recipient;
  let stranger = opts.stranger;
  let keyInfo = null;
  let client = null;
  // Local runs always use one in-process ganache chain: either booted here
  // (standalone CLI) or supplied by the demo runner (opts.provider + signers).
  let localProvider = opts.provider ?? null;
  let localAgentSigner = opts.agentSigner ?? null;
  let localVault = null;
  let localToken = null;

  if (target === "local") {
    if (localProvider) {
      if (!vaultAddr || !tokenAddr || !localAgentSigner) throw new Error("in-process local run needs opts.vault, opts.token and opts.agentSigner");
      localVault = new ethers.Contract(vaultAddr, VAULT_ABI, localProvider);
      localToken = new ethers.Contract(tokenAddr, TOKEN_ABI, localProvider);
      console.log(`local chain (supplied by caller); vault ${vaultAddr}, token ${tokenAddr}`);
    } else {
      if (vaultAddr || tokenAddr) console.log("note: --vault/--token are ignored for standalone --local (a fresh chain is booted); pass a provider in-process instead");
      local = await bootLocalChain();
      localProvider = local.provider;
      localAgentSigner = local.agent;
      localVault = local.vault;
      localToken = local.token;
      vaultAddr = local.vaultAddr;
      tokenAddr = local.tokenAddr;
      recipient = recipient ?? local.recipient;
      stranger = stranger ?? local.stranger;
      console.log(`local chain up (ganache, TCHI id); vault ${vaultAddr}, token ${tokenAddr}`);
      console.log(`recipient ${recipient} (whitelisted), stranger ${stranger}`);
    }
  } else {
    // signet
    loadEnv();
    if (!process.env.TACHI_PRIVATE_KEY) throw new Error("signet mode needs TACHI_PRIVATE_KEY in .env — run: node scripts/gen-key.mjs");
    keyInfo = deriveKeyInfo(parsePrivateKey(process.env.TACHI_PRIVATE_KEY));
    client = makeClient();
    const health = await client.getHealth();
    if (health.status !== "ok") throw new Error(`Tachi RPC not healthy: ${JSON.stringify(health)}`);
    if (!vaultAddr || !tokenAddr) {
      const depPath = path.join(ROOT, "deployments", "signet.json");
      if (!existsSync(depPath)) throw new Error("no --vault/--token given and deployments/signet.json not found — run: node scripts/deploy-signet.mjs");
      const dep = JSON.parse(readFileSync(depPath, "utf8"));
      vaultAddr = dep.vault;
      tokenAddr = dep.token;
      recipient = recipient ?? dep.recipient;
      stranger = stranger ?? dep.stranger ?? keyInfo.evmAddress;
    }
    console.log(`signet: vault ${vaultAddr} (${ADDR_URL(vaultAddr)}), agent ${keyInfo.evmAddress}`);
  }

  // ---- ENS identity (optional; unset = off, behaviour unchanged) ----
  // The agent's identity is an ENS name on Sepolia, and the strategy-wallet
  // destination is discovered by resolving its ENS name — not hard-coded.
  // Rules: a configured name with no address record is a hard error (never
  // silently fall back while claiming ENS); a name pointing at a different
  // wallet than the real agent is a hard error; a Sepolia network failure
  // only warns and falls back, and the result records resolved:false so
  // no demo can claim ENS verification that did not happen.
  let ens = { enabled: false, name: null, recipientName: null, resolved: false, identityChecked: false };
  const ensName = process.env.ENS_NAME || null;
  const ensRecipientName = process.env.ENS_RECIPIENT_NAME || null;
  if (ensName || ensRecipientName) {
    ens.enabled = true;
    ens.name = ensName;
    ens.recipientName = ensRecipientName;
    try {
      const { provider: sepolia, rpc } = await getSepoliaProvider(process.env.ENS_RPC_URL);
      ens.rpc = rpc;
      console.log(`ens: Sepolia RPC ${rpc}`);
      if (ensName) {
        const identity = await resolveEnsIdentity(sepolia, ensName);
        ens.identity = identity;
        if (!identity.address) {
          const err = new Error(`ENS name ${ensName} has no address record on Sepolia — register it and set its address first (see ENS-REGISTRATION.md)`);
          err.code = "ENS_IDENTITY_ERROR";
          throw err;
        }
        // The real agent address is known on signet (keyInfo) or via
        // ENS_AGENT_ADDRESS. Local runs use an ephemeral ganache account,
        // so the equality check is skipped there — the resolved address is
        // still logged, never claimed as the local agent.
        const expectedAgent = process.env.ENS_AGENT_ADDRESS || (target === "signet" ? keyInfo?.evmAddress : null);
        if (expectedAgent) {
          if (identity.address.toLowerCase() !== expectedAgent.toLowerCase()) {
            const err = new Error(`ENS name ${ensName} resolves to ${identity.address}, not the agent ${expectedAgent} — the name points at a different wallet`);
            err.code = "ENS_IDENTITY_ERROR";
            throw err;
          }
          ens.identityChecked = true;
          console.log(`ens: identity ${ensName} -> ${identity.address} (verified: matches agent)`);
        } else {
          console.log(`ens: identity ${ensName} -> ${identity.address} (local run: identity check skipped, agent is ephemeral)`);
        }
        if (identity.primaryNameVerified) console.log(`ens: primary name verified (${identity.primaryName})`);
        if (identity.records?.vault && vaultAddr && identity.records.vault.toLowerCase() !== vaultAddr.toLowerCase()) {
          console.log(`ens: WARNING — text record vault=${identity.records.vault} does not match this run's vault ${vaultAddr}`);
        }
        for (const [k, v] of Object.entries(identity.records ?? {})) if (v) console.log(`ens: text[${k}] = ${v}`);
      }
      // Fleet: resolve the subnames under the namespace (read-only). A
      // member with no record logs as such; fleet resolution never fails
      // the run — it is discovery, not a gate.
      if (ensName) {
        try {
          ens.fleet = await resolveFleet(sepolia, ensName);
          for (const m of ens.fleet) {
            console.log(`ens: fleet ${m.subname} (${m.role}) -> ${m.address ?? "(no record)"}`);
            if (m.lastDecision) console.log(`ens: fleet ${m.subname} lastDecision: ${m.lastDecision}`);
          }
        } catch (e) {
          console.log(`ens: WARNING — fleet resolution failed (${e.message}); continuing`);
        }
      }
      if (ensRecipientName) {
        try {
          const r = await resolveRecipientAddress(sepolia, { name: ensRecipientName, fallback: recipient });
          if (r.source === "ens") {
            recipient = r.address;
            ens.recipientAddress = r.address;
            console.log(`ens: strategy wallet ${ensRecipientName} -> ${r.address} (destination resolved by name)`);
          }
        } catch (e) {
          if (e.code === "ENS_NETWORK_ERROR") {
            console.log(`ens: WARNING — ${e.message}; using fallback recipient ${recipient} (ENS NOT verified this run)`);
            ens.error = e.message;
          } else throw e;
        }
      }
      ens.resolved = true;
    } catch (e) {
      // Hard errors (name unregistered / points at the wrong wallet) must
      // stop the run. Anything else here is a Sepolia connectivity failure:
      // warn loudly and continue without ENS verification — the Tachi demo
      // must never die because a public testnet RPC is down.
      if (e.code === "ENS_IDENTITY_ERROR") throw e;
      console.log(`ens: WARNING — Sepolia unreachable (${e.message}); continuing without ENS verification (ENS NOT verified this run)`);
      ens.error = e.message;
    }
  }

  // vault balance + proposal
  let vaultBalance;
  if (target === "local") {
    vaultBalance = await localVault.vaultBalance();
  } else {
    const res = await client.evmCall({
      from: keyInfo.evmAddress,
      to: vaultAddr,
      data: encodeFunctionData({ abi: VAULT_ABI, functionName: "vaultBalance" }),
    });
    if (res.status !== 1) throw new Error(`vaultBalance evmCall failed: ${res.error}`);
    vaultBalance = decodeFunctionResult({ abi: VAULT_ABI, functionName: "vaultBalance", data: res.return_data });
  }
  console.log(`vault balance: ${ethers.formatUnits(vaultBalance, 18)} TestUSD`);

  const proposal =
    mode === "live"
      ? await liveProposal(scenario, market, vaultBalance, recipient, stranger)
      : mockProposal(scenario, market, vaultBalance, recipient, stranger);
  const hash = reasonHash(proposal.reason);
  console.log(`proposal: ${ethers.formatUnits(proposal.amount, 18)} TestUSD -> ${proposal.to}`);
  console.log(`reason: ${proposal.reason}`);
  console.log(`reasonHash: ${hash}`);

  // execute
  let txHash, receipt, gasUsed, events = [];
  if (target === "local") {
    const tx = await localVault.connect(localAgentSigner).execute(proposal.to, proposal.amount, hash);
    txHash = tx.hash;
    receipt = await tx.wait();
    gasUsed = receipt.gasUsed;
    events = receipt.logs
      .map((l) => {
        try {
          return localVault.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      // NOTE: ethers v6 Result is array-like; {...args} only copies numeric
      // indices (named props are lost). Use toObject() for named fields.
      .map((e) => ({ name: e.name, args: e.args.toObject() }));
  } else {
    const data = encodeFunctionData({
      abi: VAULT_ABI,
      functionName: "execute",
      args: [proposal.to, proposal.amount, hash],
    });
    const sent = await sendEvm(client, keyInfo, { to: vaultAddr, data });
    txHash = sent.hash;
    receipt = sent.receipt;
    gasUsed = BigInt(receipt.gas_used);
    events = (receipt.logs || [])
      .map((l) => {
        try {
          return decodeEventLog({ abi: VAULT_ABI, data: l.data, topics: l.topics });
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .map((e) => ({ eventName: e.eventName, args: { ...e.args } }));
  }

  const executed = events.find((e) => (e.name ?? e.eventName) === "Executed");
  const rejected = events.find((e) => (e.name ?? e.eventName) === "Rejected");
  const passed = !!executed;
  const reasonCode = rejected ? Number(rejected.args.reasonCode) : null;
  const explorerUrl = target === "signet" ? TX_URL(txHash) : null;

  console.log(`receipt status: ${receipt.status} (1 = success; a Rejected outcome is still status 1, NOT a revert)`);
  console.log(`gas used: ${gasUsed} (Tachi limit 1,000,000)`);
  if (passed) console.log(`OUTCOME: PASSED — Executed, ${ethers.formatUnits(proposal.amount, 18)} TestUSD moved`);
  else console.log(`OUTCOME: REJECTED — reason code ${reasonCode} (${REASON_LABEL[reasonCode] ?? "unknown"}), vault balance unchanged`);
  if (explorerUrl) console.log(`explorer: ${explorerUrl}`);
  else console.log(`explorer: (local dry run — no Signet tx)`);

  let vaultBalanceAfter = null;
  if (target === "local") {
    vaultBalanceAfter = await localVault.vaultBalance();
  } else {
    const resAfter = await client.evmCall({
      from: keyInfo.evmAddress,
      to: vaultAddr,
      data: encodeFunctionData({ abi: VAULT_ABI, functionName: "vaultBalance" }),
    });
    if (resAfter.status === 1) vaultBalanceAfter = decodeFunctionResult({ abi: VAULT_ABI, functionName: "vaultBalance", data: resAfter.return_data });
  }

  // ---- ENS lastDecision write (opt-in, signet only, never fails run) ----
  // Writes the outcome into the ENS text record agent.lastDecision so the
  // agent's latest decision is readable from its name. Only on signet
  // (local ganache decisions are not real), only with
  // ENS_WRITE_LAST_DECISION=1, only via the delegated key — and any
  // failure (no key, wrong wallet, no funds, grant missing, RPC down) is
  // a warning, never a run failure. The result records what happened.
  let lastDecisionWrite = { attempted: false, ok: false, txHash: null, error: null };
  if (target === "signet" && process.env.ENS_WRITE_LAST_DECISION === "1" && ensName) {
    lastDecisionWrite.attempted = true;
    try {
      const value = buildLastDecisionValue({
        scenario, mode, passed, reasonCode,
        proposal: { amount: proposal.amount.toString(), to: proposal.to },
        txHash, vault: vaultAddr,
      });
      const out = await writeLastDecisionWithEnv({ name: ensName, value });
      lastDecisionWrite = { attempted: true, ok: true, txHash: out.txHash, etherscanUrl: out.etherscanUrl, error: null };
      console.log(`ens: lastDecision written on ${ensName} (tx ${out.txHash})`);
    } catch (e) {
      lastDecisionWrite = { attempted: true, ok: false, txHash: null, error: e.message };
      console.log(`ens: WARNING — lastDecision write skipped/failed (${e.message}); run result is unaffected`);
    }
  } else if (target === "local" && process.env.ENS_WRITE_LAST_DECISION === "1") {
    console.log("ens: lastDecision write skipped (local run — only signet runs write the on-chain record)");
  }

  if (local?.gp) await local.gp.disconnect();
  return {
    scenario, mode, target, market, proposal: { ...proposal, amount: proposal.amount.toString(), reasonHash: hash },
    vault: vaultAddr, token: tokenAddr, recipient, stranger,
    txHash, receiptStatus: receipt.status, gasUsed: gasUsed.toString(), passed, reasonCode,
    events: events.map((e) => ({ name: e.name ?? e.eventName, to: e.args.to, amount: e.args.amount?.toString(), reasonCode: e.args.reasonCode?.toString() })),
    explorerUrl,
    vaultBalanceBefore: vaultBalance.toString(),
    vaultBalanceAfter: vaultBalanceAfter?.toString() ?? null,
    ens,
    lastDecisionWrite,
  };
}

// ---- CLI ----------------------------------------------------------------
async function main() {
  loadEnv();
  const args = parseArgs(process.argv);
  const result = await runAgent(args);
  console.log("\n" + JSON.stringify(result, null, 2));
  if (result.receiptStatus !== 1) {
    console.error("ERROR: receipt status is not 1 — the tx reverted; the Rejected-event demo shape did not hold.");
    process.exit(1);
  }
  process.exit(0);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error("AGENT FAILED:", e.message); process.exit(1); });
