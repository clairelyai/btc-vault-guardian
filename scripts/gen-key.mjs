// Generate a FRESH Tachi keypair for Signet.
// Writes the private key ONLY to .env (never printed, never committed).
// Prints ONLY the addresses + funding instructions.
// Run: node scripts/gen-key.mjs [--force]   (--force overwrites an existing TACHI_PRIVATE_KEY in .env)
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import { ROOT, deriveKeyInfo, fundingInstructions, FAUCET_URL } from "../lib/tachi.mjs";

const force = process.argv.includes("--force");
const envPath = path.join(ROOT, ".env");
const examplePath = path.join(ROOT, ".env.example");

const example = `# BTC Vault Guardian — copy to .env and fill in. NEVER commit .env.
# Tachi deployer + agent key (secp256k1, 64 hex chars). Generate with: node scripts/gen-key.mjs
TACHI_PRIVATE_KEY=
# OpenAI key for the live agent (get it via the Secure Vault link sent 2026-12-01). Mock mode needs no key.
OPENAI_API_KEY=
# OpenAI model for live proposals. gpt-4o-mini is BANNED (retires 2027-01-14).
OPENAI_MODEL=gpt-4.1-mini
`;
if (!existsSync(examplePath)) writeFileSync(examplePath, example);

if (existsSync(envPath)) {
  const existing = readFileSync(envPath, "utf8");
  if (/^TACHI_PRIVATE_KEY=[0-9a-fA-F]{64}\s*$/m.test(existing) && !force) {
    console.error("ERROR: .env already has a TACHI_PRIVATE_KEY. Refusing to overwrite.");
    console.error("If you really want a fresh key, run: node scripts/gen-key.mjs --force");
    console.error("(The old key stays valid — you do NOT need a new one just to deploy.)");
    process.exit(1);
  }
}

const privateKey = randomBytes(32);
const info = deriveKeyInfo(privateKey);
const line = `TACHI_PRIVATE_KEY=${Buffer.from(privateKey).toString("hex")}\n`;

if (existsSync(envPath)) {
  let content = readFileSync(envPath, "utf8");
  if (/^TACHI_PRIVATE_KEY=.*$/m.test(content)) content = content.replace(/^TACHI_PRIVATE_KEY=.*$/m, line.trim());
  else content += (content.endsWith("\n") || content === "" ? "" : "\n") + line;
  writeFileSync(envPath, content);
} else {
  writeFileSync(envPath, example.replace("TACHI_PRIVATE_KEY=\n", line));
}

console.log("New Tachi key generated. Private key written ONLY to .env (not shown here, not committed).");
console.log(`  EVM address (agent + deployer): ${info.evmAddress}`);
console.log(`  tb1p address (fund THIS at the faucet): ${info.tb1p}`);
console.log(`  pubkey (x-only hex): ${info.pubKeyHex}`);
console.log("\nFund it before deploying (a few thousand sats is enough; this project needs ~2,000 sats total):");
console.log(fundingInstructions(info));
console.log(`\nThen check the funding landed: node scripts/deploy-signet.mjs --check`);
