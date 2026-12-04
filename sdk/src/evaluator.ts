// 7-card Texas Hold'em evaluator. Mirrors contracts/src/HandEvaluator.sol exactly.
// score = category * 16^5 + r1*16^4 + r2*16^3 + r3*16^2 + r4*16 + r5  (ranks 0..12)
import { rankOf, suitOf } from "./cards.ts";

export const CATEGORIES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
] as const;

const pack = (cat: number, r: number[]) => {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (r[i] ?? 0);
  return s;
};

/** Highest straight top-rank in a 13-bit rank mask, or -1. Handles the A-2-3-4-5 wheel. */
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) {
    const need = 0b11111 << (top - 4);
    if ((mask & need) === need) return top;
  }
  const wheel = (1 << 12) | 0b1111; // A,2,3,4,5
  return (mask & wheel) === wheel ? 3 : -1;
}

export function evaluate7(cards: number[]): number {
  const counts = new Array(13).fill(0);
  const suitCounts = new Array(4).fill(0);
  const suitMask = new Array(4).fill(0);
  let rankMask = 0;
  for (const c of cards) {
    const r = rankOf(c);
    const s = suitOf(c);
    counts[r]++;
    suitCounts[s]++;
    suitMask[s] |= 1 << r;
    rankMask |= 1 << r;
  }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = s;

  if (flushSuit >= 0) {
    const sf = straightTop(suitMask[flushSuit]);
    if (sf >= 0) return pack(8, [sf]);
  }

  let quad = -1, trip1 = -1, trip2 = -1, pair1 = -1, pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4 && quad < 0) quad = r;
    else if (counts[r] === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (counts[r] === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }

  const kickers = (exclude: number[], k: number) => {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < k; r--) {
      if (counts[r] > 0 && !exclude.includes(r)) out.push(r);
    }
    return out;
  };

  if (quad >= 0) return pack(7, [quad, ...kickers([quad], 1)]);
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    const p = Math.max(trip2, pair1);
    return pack(6, [trip1, p]);
  }
  if (flushSuit >= 0) {
    const r: number[] = [];
    for (let x = 12; x >= 0 && r.length < 5; x--) if (suitMask[flushSuit] & (1 << x)) r.push(x);
    return pack(5, r);
  }
  const st = straightTop(rankMask);
  if (st >= 0) return pack(4, [st]);
  if (trip1 >= 0) return pack(3, [trip1, ...kickers([trip1], 2)]);
  if (pair1 >= 0 && pair2 >= 0) return pack(2, [pair1, pair2, ...kickers([pair1, pair2], 1)]);
  if (pair1 >= 0) return pack(1, [pair1, ...kickers([pair1], 3)]);
  return pack(0, kickers([], 5));
}

export const categoryOf = (score: number) => CATEGORIES[Math.floor(score / 16 ** 5)];
