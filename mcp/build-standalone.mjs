import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
await build({
  entryPoints: ["src/worker-standalone.mjs"],
  bundle: true, format: "esm", platform: "browser", target: "es2022",
  outfile: "dist/worker-standalone.js", minify: true, logLevel: "info",
});
const buf = readFileSync("dist/worker-standalone.js");
console.log(`dist/worker-standalone.js: ${buf.length} bytes, gzip ${gzipSync(buf).length} bytes`);
