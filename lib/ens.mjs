// ENS identity layer for BTC Vault Guardian (ENSv2 on Sepolia).
//
// Why ENS, and what it actually does here (not cosmetic):
//   1. The agent HAS an identity: btcvaultguardian.eth (Sepolia) resolves
//      to the agent wallet. Anyone can look the name up and find the agent.
//   2. The destination is DISCOVERED by name: the agent resolves
//      strategy.btcvaultguardian.eth to an address before proposing a move.
//      Change the strategy wallet and only the ENS record changes — the
//      agent code and the on-chain whitelist rule do not.
//   3. Agent metadata lives in ENS text records on the name itself
//      (vault contract, guardrail rules, model, GitHub link), so the
//      agent is verifiable from its name alone, without trusting this repo.
//
// Chain note: ENS lives on Ethereum Sepolia here (chainId 11155111).
// The vault itself stays on Tachi Signet — ENS is the identity layer,
// not the settlement layer. ENS on Sepolia/testnet is allowed for the
// prize; nothing here claims a mainnet name.
//
// Official sources (checked 2026-12-05, docs.ens.domains):
//   - ENSv2 is deployed on Sepolia for testing; the Universal Resolver
//     is an upgradeable proxy at the SAME address on mainnet and Sepolia,
//     and supported libraries ship that address for both networks.
//   - Resolution goes through the Universal Resolver; text records use
//     the standard keys, and the ENSv2 Permissioned Resolver setters
//     take DNS-encoded names: setText(bytes name, string key, string value).
//   - Registering on Sepolia costs Sepolia ETH for gas + a fee in
//     MockUSDC (free mint, no access control); approve the ETH Registrar
//     before registering. ENS App for Sepolia: https://app.ens.dev/
//   - Readiness test name: ur.integration-tests.eth
//
// Addresses (ENS Docs deployments table, checked 2026-12-05):
//   Universal Resolver proxy (mainnet + Sepolia): 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe
//   UniversalResolverV2 (Sepolia):                0x4a1817d13e9cf196f471725176355c1234b63c70
//   ETHRegistry (Sepolia, ENSv2):                 0xbdc85dd5b15d7ecb354cd7cb6f2c50b4f2c4f0e2
//   ETHRegistrar (Sepolia, ENSv2):                0xa88553f454b77203b0d036a05c894d555eaaa2cc
//   Legacy registry (Sepolia):                    0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e
//   MockUSDC (Sepolia fee token):                 0x768f42455a2d082e23ceef7d51e5787c82d67a39
//
// Env (.env, never committed):
//   ENS_NAME            e.g. btcvaultguardian.eth — the agent's identity
//   ENS_RECIPIENT_NAME  e.g. strategy.btcvaultguardian.eth — destination, resolved by name
//   ENS_AGENT_ADDRESS   expected address the name must resolve to (signet agent); optional
//   ENS_RPC_URL         Sepolia RPC override; default tries the public list below
// Unset = ENS off, existing behaviour unchanged.
import { ethers } from "ethers";

export const SEPOLIA_CHAIN_ID = 11155111;
export const UNIVERSAL_RESOLVER = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";
export const UNIVERSAL_RESOLVER_V2 = "0x4a1817d13e9cf196f471725176355c1234b63c70";
export const ETH_REGISTRY_V2 = "0xbdc85dd5b15d7ecb354cd7cb6f2c50b4f2c4f0e2";
export const ETH_REGISTRAR_V2 = "0xa88553f454b77203b0d036a05c894d555eaaa2cc";
export const LEGACY_REGISTRY = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";
export const MOCK_USDC_SEPOLIA = "0x768f42455a2d082e23ceef7d51e5787c82d67a39";
export const ENS_APP_SEPOLIA = "https://app.ens.dev/";
export const ENS_EXPLORER_SEPOLIA = "https://explorer.ens.dev/";

export const DEFAULT_ENS_NAME = "btcvaultguardian.eth";
export const DEFAULT_RECIPIENT_NAME = "strategy.btcvaultguardian.eth";
export const DEFAULT_AGENT_SUBNAME = "agent.btcvaultguardian.eth";

// Text records published on btcvaultguardian.eth (set by the owner in the
// ENS App after registration — see ENS-REGISTRATION.md). Values are strings.
// Honest values for the newer keys (no invented endpoints or listings):
//   agent.interface — how to reach the agent. There is NO public MCP/A2A
//     server yet: the agent runs as a Node.js CLI (agent/agent.mjs); the
//     record says exactly that and points at the repo.
//   agent.contact — where to contact the project (the GitHub repo).
//   agent.accounts — the wallets the agent operates with, published by the
//     owner (the owner's signed record-setting transaction IS the consent).
//   agent.payment — what it prefers to be paid in (only real assets/chains).
//   agent.registry — onchain agent registry entry. NONE exists yet: leave
//     this key UNSET until the agent is actually listed somewhere. Never
//     fabricate a registry address or ID.
//   agent.lastDecision — the agent's latest decision, updated by the agent
//     itself once the owner delegates that ONE key (see EAC section below).
export const TEXT_RECORD_KEYS = [
  "description",
  "url",
  "vault", // GuardedVault contract address (Tachi Signet)
  "vault.chain", // "Tachi Signet"
  "guardrail.maxBps", // "1000" = 10% single-move cap
  "guardrail.cap", // "10% single move, whitelist-only destinations"
  "agent.model", // "gpt-4.1-mini"
  "agent.network", // "Tachi Signet"
  "agent.interface", // "Node.js CLI (agent/agent.mjs); no public MCP/A2A endpoint yet"
  "agent.contact", // "GitHub: https://github.com/clairelyai/btc-vault-guardian"
  "agent.accounts", // "agent 0x707c…c0af5; strategy 0x707c…c0af5 (same wallet today)"
  "agent.payment", // "TestUSD on Tachi Signet; Sepolia ETH + MockUSDC on Sepolia (testnet only)"
  "agent.registry", // UNSET until actually listed in an onchain agent registry
  "agent.lastDecision", // updated by the agent after each run (needs the EAC grant)
];

// ---- Fleet: the namespace is a subtree ---------------------------------
// btcvaultguardian.eth is the fleet namespace. Each fleet member is a
// subname under it. Spawning a member = creating its subname (owner action,
// in the ENS App/Explorer or via the registry). Pruning a member = deleting
// its subname from the parent (unregister: clears its resolver and
// subregistry) and revoking any roles it held. There is NO autonomous
// evolutionary loop: the agent does not spawn or prune members by itself;
// spawn/prune are owner actions, and the agent only READS the fleet.
// Current fleet (both point at 0x707c…c0af5 today because the strategy
// wallet and the agent are the same wallet in this deployment):
export const FLEET_MEMBERS = [
  { label: "agent", subname: "agent.btcvaultguardian.eth", role: "agent — proposes moves, runs OpenAI" },
  { label: "strategy", subname: "strategy.btcvaultguardian.eth", role: "strategy wallet — whitelisted vault destination" },
];

// Resolve every fleet member: address + resolver + (for the agent) its
// last-decision record. A member with no record comes back null, never
// invented. Pure read — no transactions.
export async function resolveFleet(provider, parentName = DEFAULT_ENS_NAME) {
  const members = [];
  for (const m of FLEET_MEMBERS) {
    const subname = `${m.label}.${parentName}`;
    const resolved = await resolveEnsAddress(provider, subname).catch(() => null);
    let lastDecision = null;
    if (m.label === "agent" && resolved) {
      lastDecision = await getEnsText(provider, subname, "agent.lastDecision").catch(() => null);
    }
    members.push({ ...m, subname, address: resolved?.address ?? null, resolver: resolved?.resolver ?? null, lastDecision });
  }
  return members;
}

// ---- Enhanced Access Control (EAC): the one-door key --------------------
// Verified from the official ENS docs (Permissioned Resolver, checked
// 2026-12-05): each record type has its own role; ROLE_SET_TEXT = 1 << 4,
// admin = role << 128. An argument-scoped grant is made with
// grantSetterRoles(setter, account), where setter is the ABI-encoded
// setText calldata for the ONE key — only the selector and the key matter.
// The delegate can then set ONLY that key; any other key reverts with
// EACUnauthorizedAccountRoles. Revoke with revokeRoles(resource, role,
// account), resource = keccak256(bytes(key)).
// What this does NOT grant: address records (ROLE_SET_ADDRESS), ownership
// or name transfer (registry roles), resolver changes, any other text key,
// or anything resolver-wide (grantRootRoles is the master key — never use
// it for this). One honest caveat, also from the docs: there is NO
// per-name scoping — the key can be set on EVERY name this resolver
// serves. That is acceptable here because the key (agent.lastDecision)
// is a harmless decision log, and the agent holds no other role.
export const ROLE_SET_TEXT = 1n << 4n;
export const EAC_DELEGATED_KEY = "agent.lastDecision";

// ABI-encoded setText calldata for grantSetterRoles: name "0x" and value ""
// are ignored by the resolver — only the selector and the key matter.
export function encodeSetTextSetter(key = EAC_DELEGATED_KEY) {
  return new ethers.Interface(["function setText(bytes name, string key, string value)"]).encodeFunctionData("setText", ["0x", key, ""]);
}

// EAC resource of a text key: keccak256(bytes(key)). Used by revokeRoles.
export function textKeyResource(key = EAC_DELEGATED_KEY) {
  return ethers.keccak256(ethers.toUtf8Bytes(key));
}

export const SEPOLIA_RPCS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://rpc.sepolia.org",
  "https://rpc.sepolia.ethpandaops.io",
];

const UNIVERSAL_RESOLVER_ABI = [
  "function resolve(bytes name, bytes data) view returns (bytes, address)",
  "function findResolver(bytes name) view returns (address, bytes32)",
];
const ADDR_ABI = ["function addr(bytes32 node) view returns (address)"];
const TEXT_ABI = ["function text(bytes32 node, string key) view returns (string)"];
const NAME_ABI = ["function name(bytes32 node) view returns (string)"];

export async function getSepoliaProvider(rpcUrl) {
  const urls = rpcUrl ? [rpcUrl, ...SEPOLIA_RPCS.filter((u) => u !== rpcUrl)] : SEPOLIA_RPCS;
  let lastError = null;
  for (const url of urls) {
    try {
      const p = new ethers.JsonRpcProvider(url, { chainId: SEPOLIA_CHAIN_ID, name: "sepolia" }, { staticNetwork: true });
      const chainId = Number((await p.getNetwork()).chainId);
      if (chainId !== SEPOLIA_CHAIN_ID) throw new Error(`wrong chainId ${chainId}`);
      return { provider: p, rpc: url };
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(`no Sepolia RPC reachable (${urls.join(", ")}): ${String(lastError?.message ?? lastError).slice(0, 200)}`);
}

// Resolve a name to an address through the Universal Resolver (ENSIP-10).
// Returns { address, resolver } or null when the name has no address record
// (unregistered, or registered with no address set yet). Never invents an
// address: null means "unknown", and callers must handle it explicitly.
export async function resolveEnsAddress(provider, name) {
  const node = ethers.namehash(name);
  const dnsName = ethers.dnsEncode(name);
  const data = new ethers.Interface(ADDR_ABI).encodeFunctionData("addr", [node]);
  const ur = new ethers.Contract(UNIVERSAL_RESOLVER, UNIVERSAL_RESOLVER_ABI, provider);
  let raw;
  try {
    [raw] = await ur.resolve(dnsName, data);
  } catch (e) {
    // The Universal Resolver reverts (ResolverNotFound) for names with no
    // resolver — that is a "no record" answer, not a crash.
    if (/ResolverNotFound|revert|execution reverted/i.test(e.message)) return null;
    throw e;
  }
  if (!raw || raw === "0x") return null;
  const [address] = new ethers.Interface(ADDR_ABI).decodeFunctionResult("addr", raw);
  if (!address || address === ethers.ZeroAddress) return null;
  // Which resolver answered (for display / debugging).
  let resolver = null;
  try {
    [resolver] = await ur.findResolver(dnsName);
    if (resolver === ethers.ZeroAddress) resolver = null;
  } catch {
    resolver = null;
  }
  return { address, resolver };
}

// Read one text record through the Universal Resolver. Returns the string
// or null when the record is unset / the name has no resolver.
export async function getEnsText(provider, name, key) {
  const node = ethers.namehash(name);
  const dnsName = ethers.dnsEncode(name);
  const data = new ethers.Interface(TEXT_ABI).encodeFunctionData("text", [node, key]);
  const ur = new ethers.Contract(UNIVERSAL_RESOLVER, UNIVERSAL_RESOLVER_ABI, provider);
  let raw;
  try {
    [raw] = await ur.resolve(dnsName, data);
  } catch (e) {
    if (/ResolverNotFound|revert|execution reverted/i.test(e.message)) return null;
    throw e;
  }
  if (!raw || raw === "0x") return null;
  const [value] = new ethers.Interface(TEXT_ABI).decodeFunctionResult("text", raw);
  return value === "" ? null : value;
}

// Reverse resolution: address -> primary name. The Universal Resolver
// forward-resolves the returned name and reverts with ReverseAddressMismatch
// if it does not point back at the address, so a returned name is already
// verified. Returns the name or null.
export async function getEnsPrimaryName(provider, address) {
  const reverseName = `${address.toLowerCase().slice(2)}.addr.reverse`;
  const node = ethers.namehash(reverseName);
  const dnsName = ethers.dnsEncode(reverseName);
  const data = new ethers.Interface(NAME_ABI).encodeFunctionData("name", [node]);
  const ur = new ethers.Contract(UNIVERSAL_RESOLVER, UNIVERSAL_RESOLVER_ABI, provider);
  let raw;
  try {
    [raw] = await ur.resolve(dnsName, data);
  } catch {
    return null;
  }
  if (!raw || raw === "0x") return null;
  const [value] = new ethers.Interface(NAME_ABI).decodeFunctionResult("name", raw);
  return value === "" ? null : value;
}

// Full identity lookup for one name: address + resolver + text records +
// primary-name check. Records that are unset come back as null, never as
// made-up values.
export async function resolveEnsIdentity(provider, name, keys = TEXT_RECORD_KEYS) {
  const resolved = await resolveEnsAddress(provider, name);
  const records = {};
  for (const k of keys) {
    try {
      records[k] = await getEnsText(provider, name, k);
    } catch {
      records[k] = null;
    }
  }
  let primaryName = null;
  if (resolved) {
    try {
      primaryName = await getEnsPrimaryName(provider, resolved.address);
    } catch {
      primaryName = null;
    }
  }
  return {
    name,
    address: resolved?.address ?? null,
    resolver: resolved?.resolver ?? null,
    primaryName,
    // True only when the reverse record points back at this name.
    primaryNameVerified: primaryName !== null && primaryName.toLowerCase() === name.toLowerCase(),
    records,
  };
}

// Resolve the strategy-wallet destination by ENS name.
//   - name set + resolves        -> { address, source: "ens", resolved: true }
//   - name set + no record       -> THROWS (fail closed: never silently use
//                                    a hard-coded address while claiming ENS)
//   - name set + network failure -> throws NetworkError; the caller decides
//                                    whether to fall back (it must log it)
//   - name unset                 -> { address: fallback, source: "fallback", resolved: false }
export async function resolveRecipientAddress(provider, { name, fallback }) {
  if (!name) return { address: fallback ?? null, source: "fallback", resolved: false, name: null };
  let resolved;
  try {
    resolved = await resolveEnsAddress(provider, name);
  } catch (e) {
    const err = new Error(`ENS resolution failed for ${name}: ${e.message}`);
    err.code = "ENS_NETWORK_ERROR";
    throw err;
  }
  if (!resolved) {
    const err = new Error(`ENS name ${name} has no address record on Sepolia — register it and set its address first (see ENS-REGISTRATION.md)`);
    err.code = "ENS_IDENTITY_ERROR";
    throw err;
  }
  return { address: resolved.address, source: "ens", resolved: true, name, resolver: resolved.resolver };
}
