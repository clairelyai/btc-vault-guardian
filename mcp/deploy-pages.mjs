import { readFileSync, writeFileSync } from "node:fs";
const bundle = readFileSync("dist/worker-standalone.js", "utf8");
const code = `async () => {
  const code = ${JSON.stringify(bundle)};
  const form = new FormData();
  form.append("_worker.js", new Blob([code], { type: "application/javascript+module" }), "_worker.js");
  form.append("branch", "main");
  return cloudflare.request({ method: "POST", path: \`/accounts/\${accountId}/pages/projects/btc-vault-guardian-mcp/deployments\`, body: form });
}`;
writeFileSync("/tmp/cf-deploy-pages.json", JSON.stringify({ code }));
console.log(`wrote /tmp/cf-deploy-pages.json (${Buffer.byteLength(JSON.stringify({ code }))} bytes)`);
