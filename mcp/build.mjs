// Bundle the Worker for Cloudflare (esbuild). Output: dist/worker.js
// (single file, no node_modules at deploy time). Prints sizes, incl. gzip.
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync, statSync } from "node:fs";

const result = await build({
  entryPoints: ["src/worker.mjs"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: "dist/worker.js",
  minify: true,
  sourcemap: false,
  logLevel: "info",
});
if (result.errors.length) process.exit(1);
const buf = readFileSync("dist/worker.js");
console.log(`dist/worker.js: ${buf.length} bytes, gzip ${gzipSync(buf).length} bytes`);
console.log("Workers free-plan script limit is 1 MiB compressed; paid is 10 MiB.");
