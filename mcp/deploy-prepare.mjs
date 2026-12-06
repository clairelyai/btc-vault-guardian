// Build the Cloudflare `execute` arguments for uploading dist/worker.js.
// Writes /tmp/cf-deploy-args.json (code embeds the bundle as a JSON string).
// Run after `npm run build`. Then:
//   /opt/hatch/bin/cloudflare execute --arguments-json "$(cat /tmp/cf-deploy-args.json)" --json-output-file /tmp/cf-deploy-result.json
import { readFileSync, writeFileSync } from "node:fs";

const bundle = readFileSync("dist/worker.js", "utf8");
const code = `async () => {
  const code = ${JSON.stringify(bundle)};
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js", compatibility_date: "2025-12-06" })], { type: "application/json" }));
  form.append("worker.js", new Blob([code], { type: "application/javascript+module" }), "worker.js");
  return cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/btc-vault-guardian-mcp\`, body: form });
}`;
writeFileSync("/tmp/cf-deploy-args.json", JSON.stringify({ code }));
console.log(`wrote /tmp/cf-deploy-args.json (${Buffer.byteLength(code)} bytes of code, bundle ${bundle.length} chars)`);
