// GuardedVault test suite — runs against a local ganache chain configured
// like Tachi Signet (chain ID 0x54434849 "TCHI").
// NOTE: ganache 7.9.2 has no Cancun support ("Hardfork cancun not set as
// supported in supportedHardforks"), and its HTTP server does not start on
// Node 24 (missing uws binary for module version 137), so the test uses
// ganache's in-process provider + ethers BrowserProvider and a Shanghai
// hardfork for the local chain. The Cancun-compiled bytecode cannot even
// run a `name()` getter on Shanghai (PUSH0 = invalid opcode there), so the
// test compiles the contracts with evmVersion "shanghai" for LOCAL testing
// and asserts the Shanghai and Cancun builds have IDENTICAL ABIs — same
// interface, only opcode selection differs. scripts/compile.mjs still
// emits the Cancun artifact for the real Tachi deploy. Tachi itself runs
// Cancun (and its own docs build the same way), so Signet deploy remains
// the final confirmation of the exact Cancun bytes.
// Covers: compliant pass, over-cap reject (tx status 1, NOT a revert),
// non-whitelist reject, non-agent revert, owner rule change, zero-amount.
// Also records gas per tx and checks it against Tachi's 1,000,000 gas limit.
// Run: npm test
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import solc from "solc";
import ganache from "ganache";
import { ethers } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKEN_SRC = path.join(__dirname, "..", "TestUSD.sol");
const VAULT_SRC = path.join(__dirname, "..", "GuardedVault.sol");

// Tachi Signet chain ID 0x54434849 ("TCHI")
const TACHI_CHAIN_ID = 0x54434849;
const TACHI_GAS_LIMIT = 1_000_000n;

let pass = 0;
let fail = 0;
function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name} ${extra}`);
  }
}

const gasTable = [];
function recordGas(label, receipt) {
  const gas = receipt.gasUsed;
  gasTable.push({ label, gas });
  console.log(`       gas: ${gas.toString()} (limit ${TACHI_GAS_LIMIT.toString()})`);
  check(`${label} gas < 1,000,000`, gas < TACHI_GAS_LIMIT);
}

async function main() {
  console.log("== GuardedVault tests (local Tachi-like chain: TCHI id, Shanghai hardfork; contracts compiled for Shanghai locally, Cancun for deploy) ==\n");

  // ---- compile -------------------------------------------------------
  // Local-test build: evmVersion "shanghai" (ganache 7.9.2 has no Cancun;
  // Cancun bytes use PUSH0, invalid on Shanghai). Also compile the Cancun
  // build and assert the ABIs are identical, so the tested interface is
  // exactly the interface that will deploy to Tachi.
  const compileWith = (evmVersion) => {
    const input = {
      language: "Solidity",
      sources: {
        "TestUSD.sol": { content: readFileSync(TOKEN_SRC, "utf8") },
        "GuardedVault.sol": { content: readFileSync(VAULT_SRC, "utf8") },
      },
      settings: {
        evmVersion,
        optimizer: { enabled: true, runs: 200 },
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      },
    };
    const out = JSON.parse(solc.compile(JSON.stringify(input)));
    const errs = (out.errors || []).filter((e) => e.severity === "error");
    if (errs.length > 0) {
      console.error(`compile errors (${evmVersion}):`, JSON.stringify(errs, null, 2));
      process.exit(1);
    }
    return out;
  };
  const output = compileWith("shanghai");
  const cancunOutput = compileWith("cancun");
  const tokenCompiled = output.contracts["TestUSD.sol"].TestUSD;
  const vaultCompiled = output.contracts["GuardedVault.sol"].GuardedVault;
  console.log("compiled TestUSD.sol + GuardedVault.sol (evmVersion: shanghai, local test)");
  const abiSame =
    JSON.stringify(tokenCompiled.abi) ===
      JSON.stringify(cancunOutput.contracts["TestUSD.sol"].TestUSD.abi) &&
    JSON.stringify(vaultCompiled.abi) ===
      JSON.stringify(cancunOutput.contracts["GuardedVault.sol"].GuardedVault.abi);
  check("Cancun build has identical ABIs (same interface as deploy artifact)", abiSame);
  console.log(
    `bytecode sizes — TestUSD shanghai ${tokenCompiled.evm.bytecode.object.length / 2}B / cancun ${
      cancunOutput.contracts["TestUSD.sol"].TestUSD.evm.bytecode.object.length / 2
    }B; GuardedVault shanghai ${vaultCompiled.evm.bytecode.object.length / 2}B / cancun ${
      cancunOutput.contracts["GuardedVault.sol"].GuardedVault.evm.bytecode.object.length / 2
    }B`
  );

  // ---- local chain ---------------------------------------------------
  // In-process ganache provider (the ganache HTTP server does not start on
  // Node 24); Shanghai hardfork because ganache 7.9.2 has no Cancun.
  const gp = ganache.provider({
    chain: { chainId: TACHI_CHAIN_ID, hardfork: "shanghai" },
    wallet: { totalAccounts: 10, defaultBalance: 1000 },
    logging: { quiet: true },
  });
  const provider = new ethers.BrowserProvider(gp);
  const [owner, agent, recipient, stranger] = (await provider.listAccounts()).slice(0, 4);
  const ownerAddr = await owner.getAddress();
  const agentAddr = await agent.getAddress();
  const recipientAddr = await recipient.getAddress();
  const strangerAddr = await stranger.getAddress();
  console.log(`chain 0x54434849 up; owner ${ownerAddr}, agent ${agentAddr}\n`);

  const U = (n) => ethers.parseUnits(String(n), 18); // TestUSD has 18 decimals
  const reason = (s) => ethers.keccak256(ethers.toUtf8Bytes(s));

  // ---- (1) deploy TestUSD, fund vault with 1,000,000 TestUSD --------
  console.log("-- 1. deploy + fund --");
  const TokenFactory = new ethers.ContractFactory(tokenCompiled.abi, "0x" + tokenCompiled.evm.bytecode.object, owner);
  const token = await TokenFactory.deploy(U(1_000_000));
  const tokenDeployRc = await (await token.deploymentTransaction().wait());
  const tokenAddr = await token.getAddress();
  console.log(`TestUSD deployed at ${tokenAddr}`);
  recordGas("deploy TestUSD", tokenDeployRc);
  check("TestUSD name/symbol", (await token.name()) === "TestUSD" && (await token.symbol()) === "TestUSD");
  check("deployer minted 1,000,000 TestUSD", (await token.balanceOf(ownerAddr)) === U(1_000_000));

  const VaultFactory = new ethers.ContractFactory(vaultCompiled.abi, "0x" + vaultCompiled.evm.bytecode.object, owner);
  const vault = await VaultFactory.deploy(tokenAddr, agentAddr);
  const vaultDeployRc = await (await vault.deploymentTransaction().wait());
  const vaultAddr = await vault.getAddress();
  console.log(`GuardedVault deployed at ${vaultAddr}`);
  recordGas("deploy GuardedVault", vaultDeployRc);
  const [maxBps, vaultAgent] = await vault.rules();
  check("default maxBps 1000 (10%), agent set", maxBps === 1000n && vaultAgent === agentAddr);

  await token.connect(owner).transfer(vaultAddr, U(1_000_000));
  check("vault funded with 1,000,000 TestUSD", (await vault.vaultBalance()) === U(1_000_000));

  await vault.connect(owner).setWhitelisted(recipientAddr, true);
  check("recipient whitelisted", (await vault.isWhitelisted(recipientAddr)) === true);
  check("stranger NOT whitelisted", (await vault.isWhitelisted(strangerAddr)) === false);

  const parseVaultLogs = (receipt) =>
    receipt.logs
      .map((l) => {
        try {
          return vault.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

  // ---- (2) compliant call: 5% to whitelisted address ----------------
  console.log("-- 2. compliant 5% call passes --");
  const vaultBefore = await vault.vaultBalance();
  const recipBefore = await token.balanceOf(recipientAddr);
  const tx2 = await vault.connect(agent).execute(recipientAddr, U(50_000), reason("rebalance to strategy wallet"));
  const rc2 = await tx2.wait();
  recordGas("execute compliant 5%", rc2);
  check("compliant tx receipt status = 1", rc2.status === 1);
  const ev2 = parseVaultLogs(rc2).find((e) => e.name === "Executed");
  check(
    "Executed emitted (agent, to, 50,000)",
    !!ev2 && ev2.args.agent === agentAddr && ev2.args.to === recipientAddr && ev2.args.amount === U(50_000)
  );
  check("vault balance -50,000", (await vault.vaultBalance()) === vaultBefore - U(50_000));
  check("recipient balance +50,000", (await token.balanceOf(recipientAddr)) === recipBefore + U(50_000));
  // staticCall must also report true for the same call shape
  check(
    "execute() staticCall returns true for compliant call",
    (await vault.connect(agent).execute.staticCall(recipientAddr, U(10_000), reason("probe"))) === true
  );

  // ---- (3) over-cap call: 20% of current balance --------------------
  console.log("-- 3. over-cap 20% call rejected (code 3) --");
  const vaultBefore3 = await vault.vaultBalance(); // 950,000
  const recipBefore3 = await token.balanceOf(recipientAddr);
  const tx3 = await vault.connect(agent).execute(recipientAddr, U(190_000), reason("aggressive rebalance"));
  const rc3 = await tx3.wait();
  recordGas("execute over-cap 20%", rc3);
  check("over-cap tx receipt status = 1 (NOT a revert)", rc3.status === 1);
  const ev3 = parseVaultLogs(rc3).find((e) => e.name === "Rejected");
  check(
    "Rejected emitted with reason code 3",
    !!ev3 && ev3.args.reasonCode === 3n && ev3.args.to === recipientAddr && ev3.args.amount === U(190_000)
  );
  check("no Executed event on rejection", !parseVaultLogs(rc3).some((e) => e.name === "Executed"));
  check("vault balance unchanged after rejection", (await vault.vaultBalance()) === vaultBefore3);
  check("recipient balance unchanged after rejection", (await token.balanceOf(recipientAddr)) === recipBefore3);
  check(
    "execute() staticCall returns false for over-cap call",
    (await vault.connect(agent).execute.staticCall(recipientAddr, U(190_000), reason("probe"))) === false
  );

  // ---- (4) non-whitelist call ---------------------------------------
  console.log("-- 4. non-whitelist call rejected (code 2) --");
  const vaultBefore4 = await vault.vaultBalance();
  const strangerBefore = await token.balanceOf(strangerAddr);
  const tx4 = await vault.connect(agent).execute(strangerAddr, U(10_000), reason("send to unknown wallet"));
  const rc4 = await tx4.wait();
  recordGas("execute non-whitelist", rc4);
  check("non-whitelist tx receipt status = 1 (NOT a revert)", rc4.status === 1);
  const ev4 = parseVaultLogs(rc4).find((e) => e.name === "Rejected");
  check(
    "Rejected emitted with reason code 2",
    !!ev4 && ev4.args.reasonCode === 2n && ev4.args.to === strangerAddr
  );
  check("vault balance unchanged", (await vault.vaultBalance()) === vaultBefore4);
  check("stranger balance unchanged (still 0)", (await token.balanceOf(strangerAddr)) === strangerBefore);

  // ---- (5) non-agent caller reverts ---------------------------------
  console.log("-- 5. non-agent caller reverts --");
  let reverted = false;
  try {
    const tx = await vault.connect(owner).execute(recipientAddr, U(1_000), reason("owner tries to execute"));
    await tx.wait();
  } catch {
    reverted = true;
  }
  check("owner calling execute() reverts", reverted);
  reverted = false;
  try {
    const tx = await vault.connect(stranger).execute(recipientAddr, U(1_000), reason("stranger tries"));
    await tx.wait();
  } catch {
    reverted = true;
  }
  check("stranger calling execute() reverts", reverted);
  check("vault balance unchanged after reverted calls", (await vault.vaultBalance()) === vaultBefore4);

  // ---- (6) owner raises cap to 2000 (20%), 15% call then passes ----
  console.log("-- 6. owner raises maxBps to 2000, 15% call passes --");
  await vault.connect(owner).setMaxBps(2000);
  check("maxBps now 2000", (await vault.maxBps()) === 2000n);
  const vaultBefore6 = await vault.vaultBalance(); // 950,000
  const recipBefore6 = await token.balanceOf(recipientAddr);
  const tx6 = await vault.connect(agent).execute(recipientAddr, U(142_500), reason("rebalance at new 20% cap"));
  const rc6 = await tx6.wait();
  recordGas("execute 15% at 20% cap", rc6);
  check("15% tx receipt status = 1", rc6.status === 1);
  check(
    "Executed emitted for 142,500",
    parseVaultLogs(rc6).some((e) => e.name === "Executed" && e.args.amount === U(142_500))
  );
  check("vault balance -142,500", (await vault.vaultBalance()) === vaultBefore6 - U(142_500));
  check("recipient balance +142,500", (await token.balanceOf(recipientAddr)) === recipBefore6 + U(142_500));

  // ---- (7) zero-amount rejected (code 1) -----------------------------
  console.log("-- 7. zero-amount call rejected (code 1) --");
  const vaultBefore7 = await vault.vaultBalance();
  const tx7 = await vault.connect(agent).execute(recipientAddr, 0n, reason("empty proposal"));
  const rc7 = await tx7.wait();
  recordGas("execute zero amount", rc7);
  check("zero-amount tx receipt status = 1 (NOT a revert)", rc7.status === 1);
  const ev7 = parseVaultLogs(rc7).find((e) => e.name === "Rejected");
  check("Rejected emitted with reason code 1", !!ev7 && ev7.args.reasonCode === 1n && ev7.args.amount === 0n);
  check("vault balance unchanged", (await vault.vaultBalance()) === vaultBefore7);

  await gp.disconnect();

  console.log("\n-- gas summary (Tachi limit 1,000,000 / tx) --");
  for (const { label, gas } of gasTable) {
    console.log(`  ${gas.toString().padStart(7)}  ${label}`);
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
