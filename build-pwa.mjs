// Cache name for the phone copy. Same rule as the shop build:
// sha256 of each precached file name then its bytes, first 10 hex digits.
// sw.js is not part of the hash (it holds the result). Run: node build-pwa.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const swPath = new URL("./sw.js", import.meta.url);
const sw = readFileSync(swPath, "utf8");
const block = sw.match(/var FILES = \[([\s\S]*?)\];/);
if (!block) throw new Error("sw.js is missing the FILES list");
const files = block[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
const hash = createHash("sha256");
for (const f of files) {
  if (f === "./") continue;
  hash.update(f);
  hash.update(readFileSync(new URL("./" + f, import.meta.url)));
}
const version = hash.digest("hex").slice(0, 10);
const next = sw.replace(/var VERSION = "[0-9a-f]+";/, 'var VERSION = "' + version + '";');
if (!next.includes('var VERSION = "' + version + '"')) throw new Error("could not write the cache version");
writeFileSync(swPath, next);
console.log("cache bend-calc-" + version);
