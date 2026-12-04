// Generates a real-proof fixture for a full 3-player hand (tableId 1, handId 1) that
// contracts/test/Integration.t.sol replays against the real Groth16 verifiers.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  Prover, keyFromSk, G, initialDeck, flattenDeck, unflattenDeck, aggregateKey, makeShuffleWitness,
  decryptShare, viewersFor, padViewers, shareTag, holePositions, openShare, tryDecrypt, add, sub, ZERO,
  pointToCard, type Cipher, type CircuitName, type Point,
} from "../src/index.ts";

const dir = fileURLToPath(new URL("../../web/public/circuits/", import.meta.url));
const prover = new Prover((c: CircuitName) => ({ wasm: dir + c + ".wasm", zkey: dir + c + ".zkey" }));

const N = 3;
const HAND = 1n;
const keys = [keyFromSk(1001n), keyFromSk(2002n), keyFromSk(3003n)];
const PK = aggregateKey(keys.map((k) => k.pk));
const out: Record<string, unknown> = {};
const s = (xs: bigint[]) => xs.map(String);

console.time("total");
// 1. proofs of key knowledge (reveal circuit with c0 = G)
const pok: string[] = [];
for (const k of keys) {
  const r = await prover.reveal(k, { c0: G, c1: G });
  pok.push(...s(r.proof));
}
out.pks = keys.flatMap((k) => s(k.pk));
out.pok = pok;

// 2. shuffles
let deck: Cipher[] = initialDeck();
const shuffleDecks: string[] = [];
const shuffleProofs: string[] = [];
for (let k = 0; k < N; k++) {
  const w = makeShuffleWitness();
  const r = await prover.shuffle(PK, deck, w);
  deck = unflattenDeck(r.publicSignals.slice(0, 208));
  shuffleDecks.push(...s(r.publicSignals.slice(0, 208)));
  shuffleProofs.push(...s(r.proof));
  console.log("shuffle", k);
}
out.shuffleDecks = shuffleDecks;
out.shuffleProofs = shuffleProofs;

// 3. deal: own reveals + private shares
const dealOwnD: string[] = [];
const dealOwnProofs: string[] = [];
const dealSubPos: number[] = [];
const dealSubEnv: string[] = [];
const dealSubProofs: string[] = [];
const envelopes = new Map<string, Point[]>();
for (let me = 0; me < N; me++) {
  for (const pos of holePositions(me)) {
    const r = await prover.reveal(keys[me], deck[pos]);
    dealOwnD.push(...s(r.publicSignals.slice(0, 2)));
    dealOwnProofs.push(...s(r.proof));
  }
  for (let pos = 0; pos < 2 * N; pos++) {
    const owner = Math.floor(pos / 2);
    if (owner === me) continue;
    const viewers = viewersFor(N, owner, me);
    const vpk = padViewers(viewers.map((j) => keys[j].pk));
    const r = await prover.share(keys[me], deck[pos], vpk, shareTag(HAND, pos));
    dealSubPos.push(pos);
    dealSubEnv.push(...s(r.publicSignals.slice(0, 8)));
    dealSubProofs.push(...s(r.proof));
    const E: Point[] = [];
    for (let v = 0; v < 4; v++) E.push([r.publicSignals[2 * v], r.publicSignals[2 * v + 1]]);
    envelopes.set(`${pos}:${me}`, E);
  }
  console.log("deal", me);
}
Object.assign(out, { dealOwnD, dealOwnProofs, dealSubPos, dealSubEnv, dealSubProofs });

// sanity: every viewer can read every opponent's hole card from the envelopes
const truth = (pos: number) =>
  pointToCard(sub(deck[pos].c1, keys.reduce((a, k) => add(a, decryptShare(k.sk, deck[pos])), ZERO)));
for (let owner = 0; owner < N; owner++) {
  for (const pos of holePositions(owner)) {
    for (let j = 0; j < N; j++) {
      if (j === owner) continue;
      const priv = new Map<number, Point>();
      for (let k = 0; k < N; k++) {
        if (k === owner || k === j) continue;
        const slot = viewersFor(N, owner, k).indexOf(j);
        priv.set(k, openShare(keys[j], keys[k].pk, envelopes.get(`${pos}:${k}`)![slot], shareTag(HAND, pos)));
      }
      const got = tryDecrypt(deck[pos], N, decryptShare(keys[owner].sk, deck[pos]), 1 << owner, priv, { index: j, key: keys[j] });
      if (got !== truth(pos)) throw new Error(`viewer ${j} failed to read pos ${pos}`);
    }
  }
}

// 4. public reveals: board (flop, turn, river) and showdown hole cards, per participant
const reveal = async (me: number, positions: number[]) => {
  const d: string[] = [], pr: string[] = [];
  for (const pos of positions) {
    const r = await prover.reveal(keys[me], deck[pos]);
    d.push(...s(r.publicSignals.slice(0, 2)));
    pr.push(...s(r.proof));
  }
  return { d, pr };
};
const streets: Record<string, number[]> = { flop: [6, 7, 8], turn: [9], river: [10] };
for (const [name, positions] of Object.entries(streets)) {
  const D: string[] = [], P: string[] = [];
  for (let me = 0; me < N; me++) {
    const r = await reveal(me, positions);
    D.push(...r.d); P.push(...r.pr);
  }
  out[`${name}D`] = D;
  out[`${name}Proofs`] = P;
  console.log("street", name);
}
const sdD: string[] = [], sdP: string[] = [], sdPos: number[] = [];
for (let me = 0; me < N; me++) {
  const positions = [0, 1, 2, 3, 4, 5].filter((p) => Math.floor(p / 2) !== me);
  const r = await reveal(me, positions);
  sdD.push(...r.d); sdP.push(...r.pr); sdPos.push(...positions);
}
Object.assign(out, { showdownD: sdD, showdownProofs: sdP, showdownPos: sdPos });
out.truth = Array.from({ length: 11 }, (_, p) => truth(p));

writeFileSync(new URL("../../contracts/test/vectors/fixture3.json", import.meta.url), JSON.stringify(out));
console.timeEnd("total");
await (globalThis as any).curve_bn128?.terminate?.();
process.exit(0);
