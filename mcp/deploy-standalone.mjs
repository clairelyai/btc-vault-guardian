import { readFileSync, writeFileSync } from "node:fs";
const bundle = readFileSync("dist/worker-standalone.js", "utf8");
const code = `async () => {
  const code = ${JSON.stringify(bundle)};
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js", compatibility_date: "2025-12-06" })], { type: "application/json" }));
  form.append("worker.js", new Blob([code], { type: "application/javascript+module" }), "worker.js");
  return cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/btc-vault-guardian-mcp\`, body: form });
}`;
writeFileSync("/tmp/cf-deploy-standalone.json", JSON.stringify({ code }));
console.log(`wrote /tmp/cf-deploy-standalone.json (${Buffer.byteLength(JSON.stringify({ code }))} bytes)`);
