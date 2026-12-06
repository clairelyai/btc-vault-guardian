// Deploy BTC Vault Guardian to Tachi Signet.
//   node scripts/deploy-signet.mjs --check                 # read-only: RPC health, VTXO balance, faucet status, gas estimate — sends NOTHING
//   node scripts/deploy-signet.mjs                         # full deploy (needs funded key)
//   node scripts/deploy-signet.mjs --recipient 0x...       # override the whitelisted demo recipient (default: deployer address)
//   node scripts/deploy-signet.mjs --amount 1000000        # TestUSD to mint + fund the vault with (default 1,000,000)
//
// Safety: the script FIRST checks spendable VTXOs and exits with funding
// instructions if they cannot pay gas. It never attempts a deploy it cannot
// pay for. Gas is paid in sats from VTXOs at gasPrice 1 (minimum).
// Writes deployments/signet.json with addresses, tx hashes + explorer links.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { encodeDeployData, encodeFunctionData } from "viem";
import {
  ROOT,
  loadEnv,
  makeClient,
  parsePrivateKey,
  deriveKeyInfo,
  spendable,
  sendEvm,
  fundingInstructions,
  VAULT_ABI,
  TOKEN_ABI,
  EXPLORER,
  TX_URL,
  ADDR_URL,
  FAUCET_URL,
  GAS_PRICE,
} from "../lib/tachi.mjs";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const flagValue = (flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};
const recipientFlag = flagValue("--recipient");
const amountFlag = flagValue("--amount");
const SUPPLY = BigInt(amountFlag ?? "1000000") * 10n ** 18n;

// Conservative gas budget (measured locally; docs' own ERC-20 deploy used 614,571 gas):
// deploy TestUSD ~615k + deploy GuardedVault ~661k + fund transfer ~53k + whitelist ~50k ≈ 1.38M gas ≈ 1,380 sats at gasPrice 1.
// Require 5,000 sats spendable before attempting anything.
const MIN_SPENDABLE_SATS = 5_000n;

async function main() {
  loadEnv();
  if (!process.env.TACHI_PRIVATE_KEY) {
    console.error("ERROR: no TACHI_PRIVATE_KEY in .env. Generate one first:");
    console.error("  node scripts/gen-key.mjs");
    process.exit(1);
  }
  const keyInfo = deriveKeyInfo(parsePrivateKey(process.env.TACHI_PRIVATE_KEY));
  const client = makeClient();

  console.log(`Tachi Signet deploy — deployer/agent EVM ${keyInfo.evmAddress}`);
  console.log(`tb1p (faucet) address: ${keyInfo.tb1p}`);
  console.log(`explorer: ${EXPLORER}`);

  const health = await client.getHealth();
  console.log(`RPC health: ${JSON.stringify(health)}`);
  if (health.status !== "ok") throw new Error("Tachi RPC is not healthy — aborting");

  const coins = await spendable(client, keyInfo.pubKeyHex);
  console.log(`spendable VTXOs: ${coins.count} UTXO(s), total ${coins.total} sats (need >= ${MIN_SPENDABLE_SATS} sats)`);

  // Faucet status (public, read-only)
  try {
    const r = await fetch("https://faucet.tachibtc.com/api/signet/faucet-status", { signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    console.log(`faucet: balance ${j.balanceSats} sats, degraded=${j.degraded}, caps github ${j.caps?.github} BTC / x ${j.caps?.x} BTC per 24h`);
  } catch (e) {
    console.log(`faucet status check failed (non-fatal): ${e.message}`);
  }

  if (coins.total < MIN_SPENDABLE_SATS) {
    console.log(`\nNOT FUNDED — cannot deploy yet. The key holds ${coins.total} sats; need at least ${MIN_SPENDABLE_SATS} sats of spendable VTXOs.`);
    console.log(fundingInstructions(keyInfo));
    console.log(`\nAfter claiming, re-run: node scripts/deploy-signet.mjs --check`);
    process.exit(checkOnly ? 0 : 1);
  }
  console.log("Funding OK — enough spendable VTXOs to deploy.");
  if (checkOnly) {
    console.log("\n--check only: nothing was sent. Ready to deploy — run without --check.");
    process.exit(0);
  }

  const recipient = recipientFlag ?? keyInfo.evmAddress;
  if (!/^0x[0-9a-fA-F]{40}$/.test(recipient)) throw new Error(`--recipient must be a 0x address, got: ${recipient}`);
  console.log(`demo recipient (whitelisted): ${recipient}`);

  // 1. Deploy TestUSD
  const tokenArtifact = JSON.parse(readFileSync(path.join(ROOT, "contracts", "out", "TestUSD.json"), "utf8"));
  const tokenInit = encodeDeployData({ abi: tokenArtifact.abi, bytecode: tokenArtifact.bytecode, args: [SUPPLY] });
  console.log("\n[1/4] deploying TestUSD...");
  const tokenTx = await sendEvm(client, keyInfo, { initCode: tokenInit });
  if (tokenTx.receipt.status !== 1) throw new Error(`TestUSD deploy reverted: ${JSON.stringify(tokenTx.receipt)}`);
  const tokenAddr = tokenTx.receipt.contract_address;
  console.log(`  TestUSD deployed at ${tokenAddr} (${ADDR_URL(tokenAddr)})`);
  console.log(`  tx ${tokenTx.hash} (${TX_URL(tokenTx.hash)}), gas ${tokenTx.receipt.gas_used}`);

  // 2. Deploy GuardedVault(token, agent)
  const vaultArtifact = JSON.parse(readFileSync(path.join(ROOT, "contracts", "out", "GuardedVault.json"), "utf8"));
  const vaultInit = encodeDeployData({ abi: vaultArtifact.abi, bytecode: vaultArtifact.bytecode, args: [tokenAddr, keyInfo.evmAddress] });
  console.log("\n[2/4] deploying GuardedVault...");
  const vaultTx = await sendEvm(client, keyInfo, { initCode: vaultInit });
  if (vaultTx.receipt.status !== 1) throw new Error(`GuardedVault deploy reverted: ${JSON.stringify(vaultTx.receipt)}`);
  const vaultAddr = vaultTx.receipt.contract_address;
  console.log(`  GuardedVault deployed at ${vaultAddr} (${ADDR_URL(vaultAddr)})`);
  console.log(`  tx ${vaultTx.hash} (${TX_URL(vaultTx.hash)}), gas ${vaultTx.receipt.gas_used}`);

  // 3. Fund the vault with the full TestUSD supply
  console.log("\n[3/4] funding vault with TestUSD...");
  const fundData = encodeFunctionData({ abi: TOKEN_ABI, functionName: "transfer", args: [vaultAddr, SUPPLY] });
  const fundTx = await sendEvm(client, keyInfo, { to: tokenAddr, data: fundData });
  if (fundTx.receipt.status !== 1) throw new Error(`funding transfer reverted: ${JSON.stringify(fundTx.receipt)}`);
  console.log(`  funded: ${SUPPLY / 10n ** 18n} TestUSD -> vault; tx ${fundTx.hash} (${TX_URL(fundTx.hash)}), gas ${fundTx.receipt.gas_used}`);

  // 4. Whitelist the demo recipient
  console.log("\n[4/4] whitelisting demo recipient...");
  const wlData = encodeFunctionData({ abi: VAULT_ABI, functionName: "setWhitelisted", args: [recipient, true] });
  const wlTx = await sendEvm(client, keyInfo, { to: vaultAddr, data: wlData });
  if (wlTx.receipt.status !== 1) throw new Error(`whitelist tx reverted: ${JSON.stringify(wlTx.receipt)}`);
  console.log(`  whitelisted ${recipient}; tx ${wlTx.hash} (${TX_URL(wlTx.hash)}), gas ${wlTx.receipt.gas_used}`);

  const deployment = {
    network: "tachi-signet",
    chainId: "0x54434849",
    rpc: "https://rpc-signet.tachibtc.com",
    explorer: EXPLORER,
    deployedAt: new Date().toISOString(),
    deployer: keyInfo.evmAddress,
    agent: keyInfo.evmAddress,
    tb1p: keyInfo.tb1p,
    token: tokenAddr,
    vault: vaultAddr,
    recipient,
    supplyTestUsd: (SUPPLY / 10n ** 18n).toString(),
    maxBps: 1000,
    txs: {
      deployToken: { hash: tokenTx.hash, url: TX_URL(tokenTx.hash), gasUsed: tokenTx.receipt.gas_used },
      deployVault: { hash: vaultTx.hash, url: TX_URL(vaultTx.hash), gasUsed: vaultTx.receipt.gas_used },
      fundVault: { hash: fundTx.hash, url: TX_URL(fundTx.hash), gasUsed: fundTx.receipt.gas_used },
      whitelist: { hash: wlTx.hash, url: TX_URL(wlTx.hash), gasUsed: wlTx.receipt.gas_used },
    },
    demoTxs: { scenarioA: null, scenarioB: null },
  };
  const outDir = path.join(ROOT, "deployments");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "signet.json"), JSON.stringify(deployment, null, 2));

  console.log("\nDEPLOYED TO TACHI SIGNET");
  console.log(`  TestUSD:      ${tokenAddr}`);
  console.log(`  GuardedVault: ${vaultAddr}`);
  console.log(`  agent:        ${keyInfo.evmAddress} (cap 10% per move, recipient whitelisted)`);
  console.log(`  saved to deployments/signet.json`);
  console.log(`\nNext: run the demo scenarios against Signet:`);
  console.log(`  node agent/agent.mjs --scenario A --mock --signet`);
  console.log(`  node agent/agent.mjs --scenario B --mock --signet`);
}

main().catch((e) => {
  console.error("DEPLOY FAILED:", e.message);
  process.exit(1);
});
