// Chain reads with plain fetch — no ethers, no secrets, works in Node and
// in a Cloudflare Worker (both are just fetch + js-sha3).
//   Sepolia: eth_call to the ENS Universal Resolver (address + text records).
//   Tachi Signet: POST /tachi_evmCall (the Tachi SDK's own read endpoint;
//     raw eth_call is rejected by the public RPC without an API key).
import { keccak_256 } from "js-sha3";
import { SEPOLIA, TACHI } from "./constants.mjs";

// ---- hex helpers ---------------------------------------------------------
export function hexToBytes(hex) {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2) throw new Error("odd-length hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export function bytesToHex(bytes) {
  return "0x" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function keccak256Hex(bytes) {
  return "0x" + keccak_256(bytes);
}
export function selector(signature) {
  return keccak256Hex(new TextEncoder().encode(signature)).slice(0, 10);
}
function pad32(bytes) {
  const out = new Uint8Array(32);
  out.set(bytes.slice(-32), 32 - Math.min(32, bytes.length));
  return out;
}
function concat(...arrs) {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}
function abiEncodeBytes(data) {
  const len = new Uint8Array(32);
  new DataView(len.buffer).setUint32(28, data.length);
  const padded = new Uint8Array(Math.ceil(data.length / 32) * 32);
  padded.set(data);
  return concat(len, padded);
}
function abiEncodeUint256(n) {
  const out = new Uint8Array(32);
  let v = BigInt(n);
  for (let i = 31; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
}

// ---- ENS namehash / dnsEncode -------------------------------------------
export function namehash(name) {
  let node = new Uint8Array(32); // zero
  if (!name) return node;
  for (const label of name.split(".").reverse()) {
    node = hexToBytes(keccak256Hex(concat(node, hexToBytes(keccak256Hex(new TextEncoder().encode(label))))));
  }
  return node;
}
export function dnsEncode(name) {
  const parts = [];
  for (const label of name.split(".")) {
    const b = new TextEncoder().encode(label);
    parts.push(new Uint8Array([b.length]), b);
  }
  parts.push(new Uint8Array([0]));
  return concat(...parts);
}

// ---- generic JSON-RPC ----------------------------------------------------
async function rpcCall(url, method, params, timeoutMs = 20000) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RPC ${url} HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC ${url}: ${json.error.message ?? JSON.stringify(json.error)}`);
  return json.result;
}

// ---- Sepolia / ENS -------------------------------------------------------
// resolve(bytes name, bytes data) on the Universal Resolver.
export function encodeResolveCall(name, innerData) {
  const dns = dnsEncode(name);
  const inner = typeof innerData === "string" ? hexToBytes(innerData) : innerData;
  const sel = hexToBytes(selector("resolve(bytes,bytes)"));
  const off1 = abiEncodeUint256(64);
  const off2 = abiEncodeUint256(64 + 32 + Math.ceil(dns.length / 32) * 32);
  return bytesToHex(concat(sel, off1, off2, abiEncodeBytes(dns), abiEncodeBytes(inner)));
}
export function encodeAddrCall(node) {
  return bytesToHex(concat(hexToBytes(selector("addr(bytes32)")), node));
}
function encodeTextCall(node, key) {
  const sel = hexToBytes(selector("text(bytes32,string)"));
  const keyBytes = new TextEncoder().encode(key);
  return bytesToHex(concat(sel, node, abiEncodeUint256(64), abiEncodeBytes(keyBytes)));
}
// The Universal Resolver returns (bytes result, address resolver):
// offset(32) + address(32) + offset-to-bytes(32) + bytes(len+data).
function decodeResolveResult(hex) {
  const b = hexToBytes(hex);
  if (b.length < 96) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // (bytes, address): word0 = offset to the bytes, word1 = resolver address.
  const addrBytes = b.slice(12 + 32, 32 + 32);
  const addr = "0x" + [...addrBytes].map((x) => x.toString(16).padStart(2, "0")).join("");
  const dataOff = Number(view.getBigUint64(24)); // last 8 bytes of word0
  if (dataOff + 32 > b.length) return { address: addr, data: null };
  const len = Number(view.getBigUint64(dataOff + 24));
  const data = b.slice(dataOff + 32, dataOff + 32 + len);
  return { address: addr, data };
}
function decodeAbiAddress(data) {
  if (!data || data.length < 32) return null;
  const addr = "0x" + [...data.slice(12, 32)].map((x) => x.toString(16).padStart(2, "0")).join("");
  return addr === "0x0000000000000000000000000000000000000000" ? null : addr;
}
function decodeAbiString(data) {
  if (!data || data.length < 32) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const off = Number(view.getBigUint64(24));
  if (off + 32 > data.length) return null;
  const len = Number(view.getBigUint64(off + 24));
  const s = new TextDecoder().decode(data.slice(off + 32, off + 32 + len));
  return s === "" ? null : s;
}

async function sepoliaEthCall(to, data) {
  const errors = [];
  for (const url of SEPOLIA.rpcs) {
    try {
      const result = await rpcCall(url, "eth_call", [{ to, data }, "latest"], 15000);
      return { result, rpc: url };
    } catch (e) { errors.push(`${url}: ${String(e?.message ?? e).slice(0, 160)}`); }
  }
  throw new Error(`no Sepolia RPC reachable: ${errors.join(" | ")}`);
}

export async function resolveEnsAddressLive(name) {
  const node = namehash(name);
  const { result, rpc } = await sepoliaEthCall(
    SEPOLIA.universalResolver, encodeResolveCall(name, encodeAddrCall(node)));
  const decoded = decodeResolveResult(result);
  const address = decoded?.data ? decodeAbiAddress(decoded.data) : null;
  return { address, resolver: decoded?.address ?? null, rpc };
}

export async function getEnsTextLive(name, key) {
  const node = namehash(name);
  const { result } = await sepoliaEthCall(
    SEPOLIA.universalResolver, encodeResolveCall(name, encodeTextCall(node, key)));
  const decoded = decodeResolveResult(result);
  return decoded?.data ? decodeAbiString(decoded.data) : null;
}

// Full identity: address + resolver + every text record + subnames.
// Unset records come back null — never invented.
export async function resolveEnsIdentityLive(name = SEPOLIA.ensName) {
  const { address, resolver, rpc } = await resolveEnsAddressLive(name);
  const records = {};
  for (const key of SEPOLIA.textRecordKeys) {
    try { records[key] = await getEnsTextLive(name, key); }
    catch { records[key] = null; }
  }
  const subnames = [];
  for (const s of SEPOLIA.subnames) {
    try {
      const r = await resolveEnsAddressLive(s.subname);
      subnames.push({ ...s, address: r.address, resolver: r.resolver });
    } catch (e) {
      subnames.push({ ...s, address: null, resolver: null, error: String(e.message).slice(0, 160) });
    }
  }
  return {
    name, chain: "Sepolia", chainId: SEPOLIA.chainId,
    address, resolver, rpc,
    primaryName: null, // reverse record not set (verified 2026-12-06); do not claim one
    primaryNameSet: false,
    records, subnames,
  };
}

// ---- Tachi Signet (read-only evmCall) ------------------------------------
async function tachiEvmCall(to, data, { timeoutMs = 30000, tries = 2 } = {}) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(TACHI.rpcRest, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ from: TACHI.evmCallFrom, to, data }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Tachi evmCall HTTP ${res.status}`);
      const json = await res.json();
      if (json.status !== 1) throw new Error(`evmCall reverted: ${json.error ?? "status " + json.status}`);
      return json.return_data;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw lastErr;
}
function decodeUint256(hex) {
  return BigInt(hex);
}
function decodeAddress32(hex) {
  const b = hexToBytes(hex);
  return "0x" + [...b.slice(12, 32)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function getVaultStatusLive() {
  const [balanceHex, maxBpsHex, agentHex] = await Promise.all([
    tachiEvmCall(TACHI.token, bytesToHex(concat(
      hexToBytes(selector("balanceOf(address)")), pad32(hexToBytes(TACHI.vault))))),
    tachiEvmCall(TACHI.vault, selector("maxBps()")),
    tachiEvmCall(TACHI.vault, selector("agent()")),
  ]);
  const balanceRaw = decodeUint256(balanceHex);
  const maxBps = Number(decodeUint256(maxBpsHex));
  const agent = decodeAddress32(agentHex);
  return {
    balanceRaw: balanceRaw.toString(),
    balanceTestUSD: formatTokenAmount(balanceRaw, TACHI.tokenDecimals),
    maxBps,
    agent,
  };
}

export function formatTokenAmount(raw, decimals) {
  const s = raw.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, -decimals).replace(/^0+(?=\d)/, "") || "0";
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}
