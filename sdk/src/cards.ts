// Card encoding: card i (0..51) <-> plaintext point M_i = (i+1) * G.
// rank = i % 13 (0 = "2" ... 12 = "A"), suit = floor(i / 13).
import { G, mul, ZERO, type Point } from "./curve.ts";

export const DECK_SIZE = 52;
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
export const SUITS = ["s", "h", "d", "c"] as const;
export const SUIT_GLYPHS = ["♠", "♥", "♦", "♣"] as const;

export const rankOf = (c: number) => c % 13;
export const suitOf = (c: number) => Math.floor(c / 13);
export const cardName = (c: number) => `${RANKS[rankOf(c)]}${SUITS[suitOf(c)]}`;

let _points: Point[] | null = null;
let _byX: Map<bigint, number> | null = null;

export function cardPoints(): Point[] {
  if (!_points) {
    _points = [];
    for (let i = 0; i < DECK_SIZE; i++) _points.push(mul(G, BigInt(i + 1)));
  }
  return _points;
}

/** Map a decrypted plaintext point back to its card index, or -1 if it is not a card. */
export function pointToCard(p: Point): number {
  if (!_byX) {
    _byX = new Map();
    cardPoints().forEach((pt, i) => _byX!.set(pt[0], i));
  }
  const i = _byX.get(p[0]);
  if (i === undefined) return -1;
  return cardPoints()[i][1] === p[1] ? i : -1;
}

/** A deck is 52 ElGamal ciphertexts (c0, c1). */
export interface Cipher {
  c0: Point;
  c1: Point;
}

/** The starting deck: (identity, M_i). Everyone can compute it. */
export function initialDeck(): Cipher[] {
  return cardPoints().map((m) => ({ c0: ZERO, c1: m }));
}

/** Flat layout used by the circuit and the contract: [c0.x*52, c0.y*52, c1.x*52, c1.y*52]. */
export function flattenDeck(deck: Cipher[]): bigint[] {
  const n = deck.length;
  const out = new Array<bigint>(4 * n);
  deck.forEach((c, i) => {
    out[i] = c.c0[0];
    out[n + i] = c.c0[1];
    out[2 * n + i] = c.c1[0];
    out[3 * n + i] = c.c1[1];
  });
  return out;
}

export function unflattenDeck(flat: readonly bigint[]): Cipher[] {
  const n = flat.length / 4;
  const deck: Cipher[] = [];
  for (let i = 0; i < n; i++) {
    deck.push({ c0: [flat[i], flat[n + i]], c1: [flat[2 * n + i], flat[3 * n + i]] });
  }
  return deck;
}
