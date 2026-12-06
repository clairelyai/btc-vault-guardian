// ENS Sepolia availability + resolution check (read-only, no keys, no txs).
// Verifies the ENSv2 Sepolia deployment from the official ENS docs
// (docs.ens.domains/learn/deployments, checked 2026-12-05):
//   - Universal Resolver proxy (same address mainnet + Sepolia):
//     0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe
//   - UniversalResolverV2 (Sepolia): 0x4a1817d13e9cf196f471725176355c1234b63c70
//   - ETHRegistry (Sepolia, ENSv2): 0xbdc85dd5b15d7ecb354cd7cb6f2c50b4f2c4f0e2
//   - ETHRegistrar (Sepolia, ENSv2): 0xa88553f454b77203b0d036a05c894d555eaaa2cc
//   - Legacy registry (Sepolia): 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e
//   - MockUSDC (Sepolia fee token): 0x768f42455a2d082e23ceef7d51e5787c82d67a39
//
// Availability signal: UniversalResolver.findResolver(name) returns
// address(0) when no resolver is set for the name — a registered name
// always has a resolver (the ENS App sets one at registration). The
// legacy registry owner() is a second, v1-only signal. Sanity check:
// the ENS docs' readiness test name ur.integration-tests.eth must
// return a resolver; a random gibberish name must return address(0).
//
// Usage:
//   node scripts/ens-check.mjs [name1.eth name2.eth ...]   # availability
//   node scripts/ens-check.mjs --resolve <name> [key ...]  # live resolution
//     (proves the lib/ens.mjs resolution path: address + text records +
//      primary name, via the Universal Resolver on Sepolia)
// Defaults: btcvaultguardian.eth vaultguardian.eth btc-vault-guardian.eth
import { ethers } from "ethers";
import { getSepoliaProvider, resolveEnsIdentity, UNIVERSAL_RESOLVER } from "../lib/ens.mjs";

export const SEPOLIA_CHAIN_ID = 11155111;
export const UNIVERSAL_RESOLVER_PROXY = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";
export const UNIVERSAL_RESOLVER_V2 = "0x4a1817d13e9cf196f471725176355c1234b63c70";
export const ETH_REGISTRY_V2 = "0xbdc85dd5b15d7ecb354cd7cb6f2c50b4f2c4f0e2";
export const ETH_REGISTRAR_V2 = "0xa88553f454b77203b0d036a05c894d555eaaa2cc";
export const LEGACY_REGISTRY = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";
export const MOCK_USDC_SEPOLIA = "0x768f42455a2d082e23ceef7d51e5787c82d67a39";
export const ENS_APP_SEPOLIA = "https://app.ens.dev/";

const RPCS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://rpc.sepolia.org",
  "https://rpc.sepolia.ethpandaops.io",
];

const FIND_RESOLVER_ABI = ["function findResolver(bytes name) view returns (address, bytes32)"];
const LEGACY_REGISTRY_ABI = ["function owner(bytes32 node) view returns (address)"];

async function connect() {
  for (const url of RPCS) {
    try {
      const p = new ethers.JsonRpcProvider(url, { chainId: SEPOLIA_CHAIN_ID, name: "sepolia" }, { staticNetwork: true });
      const chainId = Number(await p.getNetwork().then((n) => n.chainId));
      if (chainId !== SEPOLIA_CHAIN_ID) throw new Error(`wrong chainId ${chainId}`);
      return { provider: p, rpc: url };
    } catch (e) {
      console.log(`rpc ${url} failed: ${String(e.message).slice(0, 120)}`);
    }
  }
  throw new Error("no Sepolia RPC reachable");
}

export async function checkName(provider, name) {
  const dnsName = ethers.dnsEncode(name);
  const node = ethers.namehash(name);
  const out = { name, namehash: node, findResolver: null, findResolverNode: null, legacyOwner: null, available: null, error: null };
  try {
    // Try the proxy first (the address libraries ship), fall back to the direct V2 contract.
    for (const ur of [UNIVERSAL_RESOLVER_PROXY, UNIVERSAL_RESOLVER_V2]) {
      try {
        const c = new ethers.Contract(ur, FIND_RESOLVER_ABI, provider);
        const [resolver, resolvedNode] = await c.findResolver(dnsName);
        out.findResolver = resolver;
        out.findResolverNode = resolvedNode;
        out.findResolverVia = ur;
        break;
      } catch (e) {
        out.findResolverError = `${ur}: ${String(e.message).slice(0, 100)}`;
      }
    }
    try {
      const reg = new ethers.Contract(LEGACY_REGISTRY, LEGACY_REGISTRY_ABI, provider);
      out.legacyOwner = await reg.owner(node);
    } catch (e) {
      out.legacyOwnerError = String(e.message).slice(0, 100);
    }
    // Available = no resolver found AND no legacy owner. If either side
    // claims the name, treat it as taken (fail closed).
    const resolverTaken = out.findResolver && out.findResolver !== ethers.ZeroAddress;
    const legacyTaken = out.legacyOwner && out.legacyOwner !== ethers.ZeroAddress;
    out.available = !resolverTaken && !legacyTaken;
  } catch (e) {
    out.error = String(e.message).slice(0, 300);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--resolve") {
    const name = args[1];
    if (!name) throw new Error("usage: node scripts/ens-check.mjs --resolve <name.eth> [text-key ...]");
    const keys = args.slice(2).length ? args.slice(2) : ["description", "url"];
    const { provider, rpc } = await getSepoliaProvider(process.env.ENS_RPC_URL);
    console.log(`Sepolia RPC: ${rpc} (chainId 11155111)`);
    console.log(`Universal Resolver: ${UNIVERSAL_RESOLVER}`);
    const id = await resolveEnsIdentity(provider, name, keys);
    console.log(`\n${id.name}:`);
    console.log(`  address: ${id.address ?? "(no address record)"}`);
    console.log(`  resolver: ${id.resolver ?? "(none)"}`);
    console.log(`  primary name: ${id.primaryName ?? "(none)"} ${id.primaryNameVerified ? "(verified: points back at this name)" : ""}`);
    for (const [k, v] of Object.entries(id.records)) console.log(`  text[${k}]: ${v ?? "(unset)"}`);
    console.log("\n" + JSON.stringify({ rpc, ...id }, null, 2));
    return;
  }
  const names = args.length ? args : ["btcvaultguardian.eth", "vaultguardian.eth", "btc-vault-guardian.eth"];
  const { provider, rpc } = await connect();
  console.log(`Sepolia RPC: ${rpc} (chainId ${SEPOLIA_CHAIN_ID})`);
  console.log(`Universal Resolver proxy: ${UNIVERSAL_RESOLVER_PROXY}`);
  // Sanity checks: the ENS docs' readiness test name must resolve,
  // and a gibberish name must not.
  const sanity = await checkName(provider, "ur.integration-tests.eth");
  console.log(`\nsanity — ur.integration-tests.eth: findResolver=${sanity.findResolver} legacyOwner=${sanity.legacyOwner}`);
  const gibberish = await checkName(provider, "zxqvkjwlrpzqmxn.eth");
  console.log(`sanity — zxqvkjwlrpzqmxn.eth: findResolver=${gibberish.findResolver} legacyOwner=${gibberish.legacyOwner} available=${gibberish.available}`);
  const results = [];
  for (const n of names) {
    const r = await checkName(provider, n);
    results.push(r);
    console.log(`\n${r.name}:`);
    console.log(`  findResolver: ${r.findResolver} (via ${r.findResolverVia ?? "n/a"})`);
    console.log(`  legacy registry owner: ${r.legacyOwner}`);
    console.log(`  => ${r.available === true ? "AVAILABLE (no resolver, no owner)" : r.available === false ? "TAKEN" : "UNKNOWN — " + (r.error ?? r.findResolverError ?? "?")}`);
  }
  console.log("\n" + JSON.stringify({ rpc, sanity: { name: sanity.name, findResolver: sanity.findResolver }, results }, null, 2));
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) main().catch((e) => { console.error("ENS CHECK FAILED:", e.message); process.exit(1); });
