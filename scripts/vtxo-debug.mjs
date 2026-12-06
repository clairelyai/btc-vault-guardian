import { createHash } from "node:crypto";
import { loadEnv, makeClient, parsePrivateKey, deriveKeyInfo } from "../lib/tachi.mjs";
import { secp256k1 } from "@noble/curves/secp256k1.js";

const N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
function taggedHash(tag, msg) {
  const tagHash = createHash("sha256").update(tag).digest();
  return createHash("sha256").update(Buffer.concat([tagHash, tagHash, msg])).digest();
}

loadEnv();
const keyInfo = deriveKeyInfo(parsePrivateKey(process.env.TACHI_PRIVATE_KEY));
const P = Buffer.from(keyInfo.pubKeyHex, "hex");
const t = taggedHash("TapTweak", P);
const tBig = BigInt("0x" + t.toString("hex")) % N;
const Ppoint = secp256k1.Point.fromHex("02" + keyInfo.pubKeyHex);
const Qpoint = Ppoint.add(secp256k1.Point.BASE.multiply(tBig));
const Q = Buffer.from(Qpoint.toBytes(true)).subarray(1);
const Qhex = Q.toString("hex");
console.log("internal P:", keyInfo.pubKeyHex);
console.log("tweaked Q :", Qhex);
console.log("tb1p (encodes P):", keyInfo.tb1p);

const client = makeClient();
const byQ = await client.getAddressVtxos(Qhex).catch(e => "ERR: " + e.message);
console.log("getAddressVtxos(Q):", JSON.stringify(byQ));
const byAddr = await client.getAddressVtxos(keyInfo.tb1p).catch(e => "ERR: " + e.message);
console.log("getAddressVtxos(tb1p):", JSON.stringify(byAddr));
const list = await client.listVtxos({ page: 1, page_size: 5 }).catch(e => "ERR: " + e.message);
console.log("listVtxos latest 5:", JSON.stringify(list, null, 2).slice(0, 2500));
