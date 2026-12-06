// Shared Tachi Signet helpers — SDK flow exactly as the official Tachi docs
// (docs.tachibtc.com/evm/): evmCall simulation -> buildDeployTx/buildCallTx
// -> signEVMTx -> sendEvmTx -> getEvmReceipt -> check receipt.status.
// Signet evmCall latency from the sandbox is erratic (observed 441ms, ~59s,
// one timeout, one fetch failure), so every RPC read retries with a long
// timeout; never trust a single fast failure.
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import dotenv from "dotenv";
import { schnorr } from "@noble/curves/secp256k1.js";
import { bech32m } from "bech32";
import {
  TachiClient,
  evmAddressFromPubKey,
  buildDeployTx,
  buildCallTx,
  signEVMTx,
  evmTxHash,
  maxGasFeeSats,
} from "@tachibtc/tachi-sdk-ts";
import { keccak256 as viemKeccak256, toHex } from "viem";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RPC_URL = "https://rpc-signet.tachibtc.com";
export const EXPLORER = "https://signet.tachibtcscan.com";
export const FAUCET_URL = "https://faucet.tachibtc.com/signet";
export const TACHI_CHAIN_ID = 0x54434849; // "TCHI"
export const MAX_GAS = 1_000_000n;
export const GAS_PRICE = 1n; // millisats per gas (minimum 1)
export const TX_URL = (hash) => `${EXPLORER}/tx/${hash}`;
export const ADDR_URL = (addr) => `${EXPLORER}/address/${addr}`;

export const VAULT_ABI = JSON.parse(readFileSync(path.join(ROOT, "contracts", "out", "GuardedVault.json"), "utf8")).abi;
export const TOKEN_ABI = JSON.parse(readFileSync(path.join(ROOT, "contracts", "out", "TestUSD.json"), "utf8")).abi;

export function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  if (existsSync(envPath)) dotenv.config({ path: envPath, quiet: true });
}

export function makeClient() {
  // 120s timeout: SDK default 30s is too short for signet evmCall (seen ~59s).
  return new TachiClient({ baseUrl: RPC_URL, timeoutMs: 120000 });
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Retry a read-only fn up to `tries` times (evmCall is flaky on signet). */
export async function withRetry(fn, { tries = 3, delayMs = 5000, label = "call" } = {}) {
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      console.log(`  [retry] ${label} attempt ${i} failed: ${e.message}`);
      if (i < tries) await sleep(delayMs);
    }
  }
  throw lastErr;
}

export function parsePrivateKey(hex) {
  const clean = hex.trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) throw new Error("TACHI_PRIVATE_KEY must be 64 hex chars (32 bytes)");
  return Uint8Array.from(Buffer.from(clean, "hex"));
}

/** Derive everything a fresh secp256k1 key implies on Tachi. */
export function deriveKeyInfo(privateKey) {
  const pubKey = schnorr.getPublicKey(privateKey); // 32-byte x-only
  const pubKeyHex = Buffer.from(pubKey).toString("hex");
  const evmAddress = evmAddressFromPubKey(pubKey);
  // P2TR (taproot) address for the faucet: bech32m, HRP "tb" (signet), witness v1.
  const tb1p = bech32m.encode("tb", [1, ...bech32m.toWords(pubKey)]);
  return { privateKey, pubKey, pubKeyHex, evmAddress, tb1p };
}

export function makeSigner(privateKey) {
  return (sigHash) => schnorr.sign(sigHash, privateKey);
}

/** Spendable (unspent, unlocked) VTXOs for a pubkey. Returns { ids, total }. */
export async function spendable(client, pubKeyHex) {
  const res = await withRetry(() => client.getAddressVtxos(pubKeyHex), { label: "getAddressVtxos" });
  const vtxos = res?.vtxos ?? (Array.isArray(res) ? res : []);
  const coins = vtxos.filter((v) => !v.spent && !v.locked);
  return {
    ids: coins.map((v) => v.id),
    total: coins.reduce((sum, v) => sum + BigInt(v.amount), 0n),
    count: coins.length,
  };
}

export async function getNonce(client, pubKeyHex) {
  const res = await withRetry(() => client.getEvmNonce(pubKeyHex), { label: "getEvmNonce" });
  // SDK returns { nonce } (or a bare number in older shapes) — handle both.
  const n = res?.nonce ?? res;
  return BigInt(n);
}

/** Wait until a tx is in a block. getEvmReceipt rejects until then. */
export async function waitForReceipt(client, hash, { tries = 90, delayMs = 2000 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      return await client.getEvmReceipt(hash);
    } catch {
      await sleep(delayMs);
    }
  }
  throw new Error(`no receipt for ${hash} after ${tries * delayMs}ms`);
}

/**
 * Send one EVM tx the documented way: simulate with evmCall (with retry),
 * size gas at sim * 1.2, build + sign, broadcast, wait for receipt.
 * `build` is { initCode } for a deploy or { to, data } for a call.
 * On a transport error during broadcast, the hash is deterministic, so we
 * check whether the tx actually landed before giving up.
 * Returns { hash, receipt, gasLimit }.
 */
export async function sendEvm(client, keyInfo, build) {
  const { pubKeyHex, evmAddress: me } = keyInfo;
  const signer = makeSigner(keyInfo.privateKey);

  const sim = await withRetry(
    () =>
      client.evmCall(
        "initCode" in build
          ? { from: me, data: build.initCode }
          : { from: me, to: build.to, data: build.data }
      ),
    { label: "evmCall simulation" }
  );
  if (sim.status !== 1) throw new Error(`simulation failed: ${sim.error || "status " + sim.status}`);
  const gasLimit = BigInt(Math.ceil(Number(sim.gas_used) * 1.2));
  if (gasLimit > MAX_GAS) throw new Error(`gas needed ${gasLimit} exceeds Tachi limit ${MAX_GAS}`);

  const coins = await spendable(client, pubKeyHex);
  const maxFee = maxGasFeeSats({ gasLimit, gasPrice: GAS_PRICE });
  if (coins.total < maxFee) {
    throw new Error(
      `insufficient VTXOs: have ${coins.total} sats, need ${maxFee} sats max fee for this tx. Fund ${keyInfo.tb1p} at ${FAUCET_URL} first.`
    );
  }
  const common = {
    inputs: coins.ids,
    outputs: [{ owner: keyInfo.pubKey, amount: coins.total - maxFee }],
    pubKey: keyInfo.pubKey,
    nonce: await getNonce(client, pubKeyHex),
    gasLimit,
    gasPrice: GAS_PRICE,
  };
  const tx = await signEVMTx(
    "initCode" in build ? buildDeployTx({ ...common, initCode: build.initCode }) : buildCallTx({ ...common, ...build }),
    signer
  );
  const hash = await evmTxHash(tx);

  let sent;
  try {
    sent = await client.sendEvmTx(tx);
  } catch (e) {
    // Transport error: the tx may still have been broadcast. Check by hash.
    console.log(`  sendEvmTx transport error (${e.message}) — checking whether ${hash} landed...`);
    try {
      const receipt = await waitForReceipt(client, hash, { tries: 30, delayMs: 2000 });
      return { hash, receipt, gasLimit };
    } catch {
      throw new Error(`sendEvmTx failed (${e.message}) and no receipt found for ${hash}`);
    }
  }
  const code = sent?.result?.code ?? sent?.code;
  if (code !== 0) throw new Error(`broadcast rejected (code ${code}): ${sent?.result?.log ?? sent?.log ?? "no log"}`);

  const receipt = await waitForReceipt(client, hash);
  return { hash, receipt, gasLimit };
}

/** reasonHash for an agent reason string (stored on-chain with the events). */
export function reasonHash(reason) {
  return viemKeccak256(toHex(new TextEncoder().encode(reason)));
}

export function fundingInstructions(keyInfo) {
  return [
    `1. Open ${FAUCET_URL} in a browser (Cloudflare check may appear).`,
    `2. Sign in with GitHub (up to 0.005 BTC / 24h) or X (up to 0.0005 BTC / 24h).`,
    `3. Paste this tb1p address: ${keyInfo.tb1p}`,
    `4. Claim. A few thousand sats is enough for many deploys + calls (this project needs ~2,000 sats total at gasPrice 1).`,
    `5. Wait for confirmation, then re-run with --check to confirm the VTXOs arrived.`,
    `   Faucet status (2026-12-03): funded, 5,447,972,370 sats spendable, not degraded.`,
  ].join("\n");
}
