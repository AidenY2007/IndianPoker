// Generates hand-evaluator vectors so the Solidity evaluator is tested against the TS one.
import { writeFileSync } from "node:fs";
import { evaluate7 } from "../src/evaluator.ts";

const cards: number[] = [];
const scores: number[] = [];
const push = (h: number[]) => { cards.push(...h); scores.push(evaluate7(h)); };
const c = (s: string) => "shdc".indexOf(s[1]) * 13 + "23456789TJQKA".indexOf(s[0]);
for (const h of [
  "As Ks Qs Js Ts 2d 3c", "5h 4h 3h 2h Ah Kd Kc", "9s 9h 9d 9c 2s 3h 4d", "9s 9h 9d 2c 2s 3h 4d",
  "9s 9h 9d 2c 2s 2h 4d", "As 9s 7s 4s 2s Kd Kc", "As 2d 3c 4h 5s Kd Qc", "9s 9h 9d Ac 2s 3h 5d",
  "9s 9h 4d 4c 2s 2h Ad", "9s 9h 4d 5c 2s Jh Ad", "9s 8h 4d 5c 2s Jh Ad", "As Ah Ad Ks Kh Kd 2c",
  "2s 3s 4s 5s 6s 7s 8s", "As Ks Qs Js 9s 8s Td", "Ts Js Qs Ks As 9s 8s", "6s 5d 4c 3h 2s Kd Kc",
]) push(h.split(" ").map(c));
// random hands
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < 3000; i++) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let j = 51; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [deck[j], deck[k]] = [deck[k], deck[j]]; }
  push(deck.slice(0, 7));
}
writeFileSync(new URL("../../contracts/test/vectors/hands.json", import.meta.url), JSON.stringify({ cards, scores }));
console.log("wrote", scores.length, "vectors");
