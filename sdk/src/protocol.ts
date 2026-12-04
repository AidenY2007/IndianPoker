// Indian Hold'em mental-poker protocol (pure math, no chain, no proofs).
//
// Notation for a hand with n participants (indices 0..n-1, seat order):
//   - deck positions 2k, 2k+1 are participant k's hole cards
//   - positions 2n .. 2n+4 are the board (flop 3, turn 1, river 1)
//   - every card is ElGamal-encrypted under PK = sum(pk_k): (c0, c1) with c1 = M + r*PK, c0 = r*G
//   - participant k's decryption share for a card is d_k = sk_k * c0
//   - plaintext M = c1 - sum_k d_k   (needs ALL n shares)
//
// Indian rule: for participant i's hole card, every share except the ones held by
// the other participants may go public. The owner publishes d_i openly at deal time.
// Each other participant k sends d_k privately (one-time-padded) to every
// participant j not in {i, k}. So every j != i learns all n shares; i never does.
import { poseidon4 } from "poseidon-lite";
import { G, ZERO, add, mul, sub, sumPoints, randomScalar, type Point, type KeyPair } from "./curve.ts";
import { pointToCard, type Cipher, DECK_SIZE } from "./cards.ts";

export const MAX_PLAYERS = 6;
export const VIEWER_SLOTS = MAX_PLAYERS - 2;
export const BOARD_SIZE = 5;

export const holePositions = (k: number): [number, number] => [2 * k, 2 * k + 1];
export const boardPosition = (n: number, i: number) => 2 * n + i;
export const ownerOf = (pos: number, n: number) => (pos < 2 * n ? Math.floor(pos / 2) : -1);
export const dealtCount = (n: number) => 2 * n + BOARD_SIZE;

/** Binds one-time pads to this exact hand and deck position. Must match the contract. */
export const shareTag = (handId: bigint, pos: number): bigint => handId * 64n + BigInt(pos);

/** Participants that receive sender k's private share for the owner i's card, in order. */
export function viewersFor(n: number, owner: number, sender: number): number[] {
  const v: number[] = [];
  for (let j = 0; j < n; j++) if (j !== owner && j !== sender) v.push(j);
  return v;
}

export const aggregateKey = (pks: Point[]): Point => sumPoints(pks);

// ---------------------------------------------------------------- shuffle

export interface ShuffleWitness {
  perm: number[]; // output i takes input perm[i]
  R: bigint[];
  A: bigint[]; // N*N permutation matrix, A[i*N + perm[i]] = 1
}

export function randomPermutation(n: number): number[] {
  const p = Array.from({ length: n }, (_, i) => i);
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  for (let i = n - 1; i > 0; i--) {
    // rejection-free enough for 52 elements with 32-bit randomness (bias < 2^-26)
    const j = buf[i] % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

export function makeShuffleWitness(n = DECK_SIZE): ShuffleWitness {
  const perm = randomPermutation(n);
  const R = Array.from({ length: n }, () => randomScalar());
  const A = new Array<bigint>(n * n).fill(0n);
  perm.forEach((src, i) => (A[i * n + src] = 1n));
  return { perm, R, A };
}

/** Reference implementation of what the shuffle circuit computes. */
export function shuffleDeck(deck: Cipher[], pk: Point, w: ShuffleWitness): Cipher[] {
  return w.perm.map((src, i) => ({
    c0: add(mul(G, w.R[i]), deck[src].c0),
    c1: add(mul(pk, w.R[i]), deck[src].c1),
  }));
}

// ---------------------------------------------------------------- shares

export const decryptShare = (sk: bigint, c: Cipher): Point => mul(c.c0, sk);

/** One-time pad scalar for a private share from `senderPk` to the holder of `peerSk`/`peerPk`. */
export function padScalar(sharedSecret: Point, tag: bigint, senderPkX: bigint): bigint {
  return poseidon4([sharedSecret[0], sharedSecret[1], tag, senderPkX]);
}

/** Sender side: E_v = d + h_v*G for each viewer pk (what the share circuit outputs). */
export function encryptShare(sender: KeyPair, c: Cipher, viewerPks: Point[], tag: bigint): Point[] {
  const d = decryptShare(sender.sk, c);
  return viewerPks.map((vpk) => {
    const S = mul(vpk, sender.sk);
    return add(d, mul(G, padScalar(S, tag, sender.pk[0])));
  });
}

/** Viewer side: recover d from E using our sk and the sender's pk. */
export function openShare(viewer: KeyPair, senderPk: Point, E: Point, tag: bigint): Point {
  const S = mul(senderPk, viewer.sk);
  return sub(E, mul(G, padScalar(S, tag, senderPk[0])));
}

/**
 * Pad unused viewer slots by repeating the FIRST real viewer's key (matches the contract).
 * Never pad with a public point like G: the pad would become Poseidon(sk*G = pk, ...),
 * which anyone could compute, leaking the share. Repeating a real viewer just duplicates
 * an envelope that is already secret.
 */
export function padViewers(pks: Point[]): Point[] {
  if (pks.length === 0) throw new Error("padViewers: need at least one real viewer (n >= 3)");
  const out = pks.slice();
  while (out.length < VIEWER_SLOTS) out.push(pks[0]);
  return out;
}

/**
 * Combine everything a viewer knows to decrypt a card.
 * @param publicSum   sum of the shares already published on-chain for this card
 * @param publicMask  bit k set => participant k's share is in publicSum
 * @param privateShares participant index -> share received privately
 * @param me          our participant index and key (our share is added if not yet public)
 * @returns card index, or -1 if some share is missing / invalid
 */
export function tryDecrypt(
  c: Cipher,
  n: number,
  publicSum: Point,
  publicMask: number,
  privateShares: Map<number, Point>,
  me?: { index: number; key: KeyPair },
): number {
  let D = publicSum;
  for (let k = 0; k < n; k++) {
    if (publicMask & (1 << k)) continue;
    if (me && k === me.index) {
      D = add(D, decryptShare(me.key.sk, c));
      continue;
    }
    const s = privateShares.get(k);
    if (!s) return -1;
    D = add(D, s);
  }
  return pointToCard(sub(c.c1, D));
}

export { ZERO };
