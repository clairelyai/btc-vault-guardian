import { readFileSync, writeFileSync } from "node:fs";
const NS = "234b8b8f46ef4fdd8631f4633e3c8a4d";
const bundle = readFileSync("dist/worker.js", "utf8");
const N = 5;
const size = Math.ceil(bundle.length / N);
for (let i = 0; i < N; i++) {
  const chunk = bundle.slice(i * size, (i + 1) * size);
  const code = `async () => { const chunk = ${JSON.stringify(chunk)}; return cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/storage/kv/namespaces/${NS}/values/chunk${i}\`, body: chunk, contentType: "text/plain" }); }`;
  writeFileSync(`/tmp/cf-chunk-${i}.json`, JSON.stringify({ code }));
  console.log(`chunk${i}: ${chunk.length} chars -> /tmp/cf-chunk-${i}.json (${Buffer.byteLength(JSON.stringify({ code }))} bytes)`);
}
