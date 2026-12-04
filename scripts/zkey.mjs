// shuffle.zkey (~110MB) is over GitHub's 100MB file limit and most static hosts' per-file
// limits (e.g. Cloudflare Pages 25MB), so it is committed and served as 20MB parts.
//   node scripts/zkey.mjs split        -> shuffle.zkey.part0..N + manifest.json (after circuits:build)
//   node scripts/zkey.mjs join         -> rebuild shuffle.zkey locally for Node (bots, tests)
//   node scripts/zkey.mjs prune-dist   -> drop the joined file from web/dist (browser loads the parts)
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../web/public/circuits/", import.meta.url));
const dist = fileURLToPath(new URL("../web/dist/circuits/", import.meta.url));
const file = dir + "shuffle.zkey";
const PART = 20 * 1024 * 1024;
const parts = () =>
  readdirSync(dir)
    .filter((f) => /^shuffle\.zkey\.part\d+$/.test(f))
    .sort((a, b) => Number(a.split("part")[1]) - Number(b.split("part")[1]));
const writeManifest = () => writeFileSync(dir + "manifest.json", JSON.stringify({ shuffle: parts() }, null, 2) + "\n");

const cmd = process.argv[2];
if (cmd === "split") {
  const buf = readFileSync(file);
  for (const p of parts()) unlinkSync(dir + p);
  for (let i = 0, k = 0; i < buf.length; i += PART, k++) writeFileSync(`${dir}shuffle.zkey.part${k}`, buf.subarray(i, i + PART));
  writeManifest();
  console.log(`split shuffle.zkey into ${parts().length} parts`);
} else if (cmd === "join") {
  const ps = parts();
  if (ps.length === 0) process.exit(0);
  const total = ps.reduce((a, p) => a + statSync(dir + p).size, 0);
  if (existsSync(file) && statSync(file).size === total) process.exit(0);
  writeFileSync(file, Buffer.concat(ps.map((p) => readFileSync(dir + p))));
  console.log(`rebuilt shuffle.zkey from ${ps.length} parts`);
} else if (cmd === "prune-dist") {
  if (existsSync(dist + "shuffle.zkey")) unlinkSync(dist + "shuffle.zkey");
  console.log("web/dist ready (shuffle.zkey served as parts)");
} else {
  console.error("usage: node scripts/zkey.mjs split|join|prune-dist");
  process.exit(1);
}
