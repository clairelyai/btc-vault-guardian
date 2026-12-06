// Compile contracts for LOCAL execution only.
// ganache 7.9.2 has no Cancun support, so local runs use evmVersion
// "shanghai" and assert the ABI is identical to the Cancun deploy artifact
// (scripts/compile.mjs). The Cancun bytes themselves are only confirmed by a
// real Signet deploy. Do NOT use this output for Signet.
import { readFileSync } from "node:fs";
import path from "node:path";
import solc from "solc";
import { ROOT } from "./tachi.mjs";

export function compileLocal() {
  const compileWith = (evmVersion) => {
    const input = {
      language: "Solidity",
      sources: {
        "TestUSD.sol": { content: readFileSync(path.join(ROOT, "contracts", "TestUSD.sol"), "utf8") },
        "GuardedVault.sol": { content: readFileSync(path.join(ROOT, "contracts", "GuardedVault.sol"), "utf8") },
      },
      settings: {
        evmVersion,
        optimizer: { enabled: true, runs: 200 },
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      },
    };
    const out = JSON.parse(solc.compile(JSON.stringify(input)));
    const errs = (out.errors || []).filter((e) => e.severity === "error");
    if (errs.length > 0) throw new Error(`compile errors (${evmVersion}): ` + JSON.stringify(errs, null, 2));
    return out;
  };
  const shanghai = compileWith("shanghai");
  const cancun = compileWith("cancun");
  const token = shanghai.contracts["TestUSD.sol"].TestUSD;
  const vault = shanghai.contracts["GuardedVault.sol"].GuardedVault;
  const abiSame =
    JSON.stringify(token.abi) === JSON.stringify(cancun.contracts["TestUSD.sol"].TestUSD.abi) &&
    JSON.stringify(vault.abi) === JSON.stringify(cancun.contracts["GuardedVault.sol"].GuardedVault.abi);
  if (!abiSame) throw new Error("local (Shanghai) ABIs differ from Cancun deploy ABIs — aborting");
  return { token, vault };
}
