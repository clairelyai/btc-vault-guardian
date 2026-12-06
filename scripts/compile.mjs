// Compile TestUSD.sol + GuardedVault.sol with solc (evmVersion: cancun)
// and write ABI + bytecode to contracts/out/ for later deploy use.
// Run: npm run compile
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import solc from "solc";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const sources = {
  "TestUSD.sol": readFileSync(path.join(ROOT, "contracts", "TestUSD.sol"), "utf8"),
  "GuardedVault.sol": readFileSync(path.join(ROOT, "contracts", "GuardedVault.sol"), "utf8"),
};

const input = {
  language: "Solidity",
  sources: Object.fromEntries(
    Object.entries(sources).map(([name, content]) => [name, { content }])
  ),
  settings: {
    evmVersion: "cancun", // Tachi runs Cancun; Solidity 0.8.30+ defaults to Prague
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === "error");
const warnings = (output.errors || []).filter((e) => e.severity === "warning");
if (warnings.length > 0) {
  console.warn("compile warnings:\n" + warnings.map((w) => w.formattedMessage).join("\n"));
}
if (errors.length > 0) {
  console.error("compile failed:", JSON.stringify(errors, null, 2));
  process.exit(1);
}

const outDir = path.join(ROOT, "contracts", "out");
mkdirSync(outDir, { recursive: true });
for (const [file, contracts] of Object.entries(output.contracts)) {
  for (const [name, compiled] of Object.entries(contracts)) {
    writeFileSync(
      path.join(outDir, `${name}.json`),
      JSON.stringify({ abi: compiled.abi, bytecode: "0x" + compiled.evm.bytecode.object }, null, 2)
    );
    console.log(`compiled ${file} -> ${name} (${compiled.abi.length} ABI entries)`);
  }
}
console.log(`wrote contracts/out/*.json (evmVersion: cancun)`);
