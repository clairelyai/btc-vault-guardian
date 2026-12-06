// CLI: write agent.lastDecision (or another single ENS text key) from the
// agent wallet on Sepolia. Testnet only; the key comes from env only.
//
// Usage:
//   node scripts/set-last-decision.mjs --dry-run [--value "..."]
//       No key needed, nothing sent. Prints the exact setText calldata, the
//       grant-time setter bytes, the revoke resource, balances, and whether
//       the EAC grant simulation passes (i.e. whether a real write would
//       succeed right now). Use this to verify encoding before the owner
//       does the grant, and after the grant to confirm the grant landed.
//   node scripts/set-last-decision.mjs --value '{"scenario":"A",...}'
//       Sends the setText tx from the agent wallet and verifies by reading
//       the record back. Needs ENS_AGENT_PRIVATE_KEY (or TACHI_PRIVATE_KEY)
//       in .env, Sepolia ETH in the agent wallet, and the owner's EAC grant.
//   node scripts/set-last-decision.mjs --from-run <result.json>
//       Builds the value from an agent run result (the JSON printed by
//       agent/agent.mjs) and sends it.
//   node scripts/set-last-decision.mjs --from-run <result.json> --dry-run
//       Same, but only prints what WOULD be written.
//
// Flags: --name <name.eth> (default ENS_NAME or btcvaultguardian.eth)
//        --key <text key>   (default agent.lastDecision)
//        --rpc <sepolia rpc url>
// Exit codes: 0 ok / dry-run ok; 2 config problem (no key, wrong wallet,
// no funds, grant missing — all explained in the message); 1 other failure.
import { readFileSync } from "node:fs";
import { ethers } from "ethers";
import { loadEnv } from "../lib/tachi.mjs";
import {
  SEPOLIA_CHAIN_ID,
  getSepoliaProvider,
  resolveEnsAddress,
  getEnsText,
  EAC_DELEGATED_KEY,
  DEFAULT_ENS_NAME,
} from "../lib/ens.mjs";
import {
  DEFAULT_RESOLVER,
  AGENT_ADDRESS,
  SEPOLIA_ETHERSCAN_TX,
  setTextCalldata,
  buildLastDecisionValue,
  getAgentSigner,
  checkWriteReady,
  writeLastDecision,
  encodeSetTextSetter,
  textKeyResource,
  ROLE_SET_TEXT,
} from "../lib/ens-write.mjs";

function parseArgs(argv) {
  const a = { dryRun: false, name: null, key: EAC_DELEGATED_KEY, value: null, fromRun: null, rpc: null };
  for (let i = 2; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--dry-run") a.dryRun = true;
    else if (v === "--name") a.name = argv[++i];
    else if (v === "--key") a.key = argv[++i];
    else if (v === "--value") a.value = argv[++i];
    else if (v === "--from-run") a.fromRun = argv[++i];
    else if (v === "--rpc") a.rpc = argv[++i];
    else if (v === "--help") {
      console.log(readFileSync(new URL(import.meta.url).pathname, "utf8").split("\n").slice(0, 30).join("\n"));
      process.exit(0);
    } else throw new Error(`unknown flag: ${v}`);
  }
  if (a.value && a.fromRun) throw new Error("pass --value OR --from-run, not both");
  return a;
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv);
  const name = args.name || process.env.ENS_NAME || DEFAULT_ENS_NAME;
  const key = args.key || EAC_DELEGATED_KEY;

  let value = args.value;
  if (args.fromRun) {
    const run = JSON.parse(readFileSync(args.fromRun, "utf8"));
    value = buildLastDecisionValue(run);
    console.log(`value built from run ${args.fromRun}:`);
  }
  if (!value && args.dryRun) {
    value = buildLastDecisionValue({
      scenario: "A", mode: "mock", passed: true, reasonCode: null,
      proposal: { amount: ethers.parseUnits("38689", 18).toString(), to: AGENT_ADDRESS },
      txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
      vault: "0x3e5683a272f482f17e2f28b9cb8963190924c488",
    });
    console.log("(dry-run sample value — pass --value or --from-run for a real one)");
  }
  if (!value) throw new Error("nothing to write: pass --value '<json>' or --from-run <agent-result.json>");

  const { provider, rpc } = await getSepoliaProvider(args.rpc || process.env.ENS_RPC_URL);
  console.log(`Sepolia RPC: ${rpc} (chainId ${SEPOLIA_CHAIN_ID})`);
  console.log(`name: ${name} | key: ${key} | resolver: ${DEFAULT_RESOLVER}`);

  // Encoding proof (no key, no network write): the grant-time setter bytes
  // must match ENS-REGISTRATION.md step 5 exactly, and the revoke resource
  // must match the documented keccak256.
  const setter = encodeSetTextSetter(key);
  const resource = textKeyResource(key);
  console.log(`\nencoding (grant-time setter, name/value ignored, only selector+key matter):`);
  console.log(`  setter:   ${setter}`);
  console.log(`  resource: ${resource}  (keccak256("${key}"), for revokeRoles)`);
  console.log(`  roleBitmap (ROLE_SET_TEXT = 1<<4): ${ROLE_SET_TEXT}`);
  console.log(`\nsetText calldata for this write:`);
  console.log(`  ${setTextCalldata(name, key, value)}`);
  console.log(`\nvalue (${value.length} chars): ${value}`);

  const current = await getEnsText(provider, name, key).catch(() => null);
  console.log(`\ncurrent on-chain ${key}: ${current === null ? "(unset)" : current}`);

  // Who would sign? In dry-run the key is optional: simulate from the
  // address the name resolves to. For a real send the key is mandatory.
  let from = null;
  let signer = null;
  if (args.dryRun) {
    const resolved = await resolveEnsAddress(provider, name);
    from = resolved?.address ?? AGENT_ADDRESS;
    console.log(`dry-run signer (from ENS resolution, no key used): ${from}`);
  } else {
    const s = getAgentSigner();
    signer = s.wallet.connect(provider);
    from = s.address;
    console.log(`signer: ${from} (key from ${s.source}; key itself never printed)`);
  }

  const balance = await provider.getBalance(from);
  console.log(`balance of ${from}: ${ethers.formatEther(balance)} Sepolia ETH`);
  if (balance === 0n) {
    console.log(`\nFUNDING NEEDED: ${from} has 0 Sepolia ETH and cannot pay gas.`);
    console.log(`The owner must send Sepolia ETH to ${from} — 0.01 ETH is ample for many writes (a setText tx costs well under 0.001 ETH at normal Sepolia gas prices).`);
    console.log(`(Pre-flight below still runs: the grant simulation needs no balance.)`);
  }

  // Simulation = the grant check. Reverts while the grant is missing.
  // checkWriteReady also enforces: name resolves to the signer, and the
  // signer has funds — so a wrong-wallet key fails here, before any send.
  try {
    const report = await checkWriteReady(provider, { name, key, value, from, resolverAddress: DEFAULT_RESOLVER });
    console.log(`\npre-flight: OK — chain ${report.chainId}, name -> ${report.nameAddress}, balance ${report.balanceEth} ETH, setText simulation PASSED (EAC grant is in place)`);
  } catch (e) {
    console.log(`\npre-flight: ${e.message}`);
    if (args.dryRun) {
      console.log(`(dry-run ends here: nothing sent. Fix the issue above, then re-run --dry-run to confirm, then run without --dry-run to write.)`);
      process.exit(2);
    }
    throw e;
  }

  if (args.dryRun) {
    console.log("\nDRY RUN OK — nothing sent. Run without --dry-run to write this value on-chain.");
    return;
  }

  console.log("\nsending setText tx...");
  const out = await writeLastDecision(provider, { name, key, value, signer });
  console.log(`\nWROTE ${key} on ${name}`);
  console.log(`  tx: ${out.txHash}`);
  console.log(`  explorer: ${out.etherscanUrl}`);
  console.log(`  read-back verified: ${out.readBack}`);
  console.log(`\nVerify anytime: npm run ens:resolve -- ${name} ${key}`);
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main().catch((e) => {
    console.error(`\nSET-LAST-DECISION FAILED: ${e.message}`);
    process.exit(e.code === "NO_AGENT_KEY" || e.code === "BAD_AGENT_KEY" || e.code === "KEY_ADDRESS_MISMATCH" || e.code === "GRANT_MISSING" || e.code === "NO_FUNDS" ? 2 : 1);
  });
}
