// Register the on-chain faucet deposit as a spendable VTXO on the Tachi ledger.
// Official docs ("First VTXO in 30 Minutes"): on-chain funding alone does NOT
// create a VTXO — a DEPOSIT TachiTx must register it ("You need both").
//   node scripts/register-deposit.mjs [--amount 500000] [--dry-run]
import { loadEnv, makeClient, parsePrivateKey, deriveKeyInfo, RPC_URL } from "../lib/tachi.mjs";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1.js";
import {
  buildTachiTxDeposit,
  signTachiTx,
  broadcastTachiTx,
  vtxoIdFromDeposit,
  waitForVtxoCommit,
  getAccountNonce,
} from "@tachibtc/taurus-vault-core";

const args = process.argv.slice(2);
const flagValue = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
const dryRun = args.includes("--dry-run");
const amountSats = BigInt(flagValue("--amount") ?? "500000");
const feeSats = BigInt(flagValue("--fee") ?? "2");

async function main() {
  loadEnv();
  if (!process.env.TACHI_PRIVATE_KEY) throw new Error("no TACHI_PRIVATE_KEY in .env");
  const keyInfo = deriveKeyInfo(parsePrivateKey(process.env.TACHI_PRIVATE_KEY));
  const priv = keyInfo.privateKey;
  const pub = Buffer.from(keyInfo.pubKey); // 32-byte x-only

  console.log(`pubkey: ${keyInfo.pubKeyHex}`);
  console.log(`tb1p:   ${keyInfo.tb1p}`);
  console.log(`amount: ${amountSats} sats`);

  // Current on-ledger nonce for this account (0 for a first action).
  const nonce = await getAccountNonce(pub, { baseUrl: RPC_URL });
  console.log(`account nonce: ${nonce}`);

  const signer = {
    publicKey: pub,
    sign: (h) => Buffer.from(secp256k1.sign(h, priv).toCompactRawBytes()),
    signSchnorr: (h) => Buffer.from(schnorr.sign(h, priv)),
  };

  const draft = buildTachiTxDeposit({ userXOnly: pub, amountSats, nonce, feeSats });
  console.log(`fee: ${feeSats} sats`);
  console.log("DEPOSIT draft built.");
  if (dryRun) { console.log("--dry-run: not signing/broadcasting."); return; }

  const signed = await signTachiTx(draft, signer);
  console.log("DEPOSIT signed.");
  const vtxoId = vtxoIdFromDeposit(signed, 0);
  console.log(`expected vtxoId: ${vtxoId.toString("hex")}`);

  const res = await broadcastTachiTx(signed, { url: `${RPC_URL}/tachi_txBroadcastSync` });
  console.log("broadcast result:", JSON.stringify(res));

  console.log("waiting for VTXO commit...");
  await waitForVtxoCommit(vtxoId, { baseUrl: RPC_URL, overallTimeoutMs: 120000, pollIntervalMs: 2000 });
  console.log("VTXO committed on the Tachi ledger.");

  // Verify via the EVM SDK path the deploy uses.
  const client = makeClient();
  const { vtxos } = await client.getAddressVtxos(keyInfo.pubKeyHex);
  const coins = (vtxos ?? []).filter((v) => !v.spent && !v.locked);
  const total = coins.reduce((s, v) => s + BigInt(v.amount), 0n);
  console.log(`spendable VTXOs now: ${coins.length} UTXO(s), total ${total} sats`);
  if (total < 5000n) throw new Error("still under 5000 spendable sats after registration");
  console.log("REGISTERED — ready to deploy. Run: node scripts/deploy-signet.mjs");
}

main().catch((e) => { console.error("REGISTER FAILED:", e.message); process.exit(1); });
