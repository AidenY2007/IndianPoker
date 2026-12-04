// shuffle.zkey (~110MB) is over GitHub's 100MB file limit, so it is committed as parts.
//   node scripts/zkey.mjs split   -> writes shuffle.zkey.part0, .part1, ... (run after circuits:build)
//   node scripts/zkey.mjs join    -> rebuilds shuffle.zkey from the parts (runs on npm install / dev / build)
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../web/public/circuits/", import.meta.url));
const file = dir + "shuffle.zkey";
const PART = 50 * 1024 * 1024;
const parts = () =>
  readdirSync(dir)
    .filter((f) => /^shuffle\.zkey\.part\d+$/.test(f))
    .sort((a, b) => Number(a.split("part")[1]) - Number(b.split("part")[1]));

const cmd = process.argv[2];
if (cmd === "split") {
  for (const p of parts()) unlinkSync(dir + p);
  const buf = readFileSync(file);
  for (let i = 0, k = 0; i < buf.length; i += PART, k++) writeFileSync(`${dir}shuffle.zkey.part${k}`, buf.subarray(i, i + PART));
  console.log(`split shuffle.zkey into ${parts().length} parts`);
} else if (cmd === "join") {
  const ps = parts();
  if (ps.length === 0) process.exit(0);
  const total = ps.reduce((a, p) => a + statSync(dir + p).size, 0);
  if (existsSync(file) && statSync(file).size === total) process.exit(0);
  writeFileSync(file, Buffer.concat(ps.map((p) => readFileSync(dir + p))));
  console.log(`rebuilt shuffle.zkey from ${ps.length} parts`);
} else {
  console.error("usage: node scripts/zkey.mjs split|join");
  process.exit(1);
}
