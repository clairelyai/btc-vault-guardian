import { loadEnv, makeClient, parsePrivateKey, deriveKeyInfo } from "../lib/tachi.mjs";
loadEnv();
const keyInfo = deriveKeyInfo(parsePrivateKey(process.env.TACHI_PRIVATE_KEY));
const client = makeClient();
console.log("pubKeyHex:", keyInfo.pubKeyHex);
console.log("tb1p:", keyInfo.tb1p);
console.log("evm:", keyInfo.evmAddress);
const res = await client.getAddressVtxos(keyInfo.pubKeyHex);
console.log("raw getAddressVtxos:", JSON.stringify(res, null, 2));
const health = await client.getHealth();
console.log("health:", JSON.stringify(health));
try {
  const status = await client.getStatus();
  console.log("status:", JSON.stringify(status));
} catch (e) { console.log("getStatus failed:", e.message); }
