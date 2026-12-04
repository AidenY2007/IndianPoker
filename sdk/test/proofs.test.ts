// Real Groth16 proofs against the built circuits (run ./circuits/build.sh first).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
// @ts-ignore
import * as snarkjs from "snarkjs";
import {
  Prover, randomKey, initialDeck, flattenDeck, aggregateKey, makeShuffleWitness, shuffleDeck,
  decryptShare, encryptShare, padViewers, shareTag, G, mul, type CircuitName,
} from "../src/index.ts";

const dir = fileURLToPath(new URL("../../web/public/circuits/", import.meta.url));
const has = existsSync(dir + "shuffle.zkey");
const prover = new Prover((c: CircuitName) => ({ wasm: dir + c + ".wasm", zkey: dir + c + ".zkey" }));
const vkey = (c: string) => JSON.parse(readFileSync(dir + c + "_vkey.json", "utf8"));

function unpack(pp: bigint[]) {
  const s = (x: bigint) => x.toString();
  return {
    protocol: "groth16", curve: "bn128",
    pi_a: [s(pp[0]), s(pp[1]), "1"],
    pi_b: [[s(pp[3]), s(pp[2])], [s(pp[5]), s(pp[4])], ["1", "0"]],
    pi_c: [s(pp[6]), s(pp[7]), "1"],
  };
}
// snarkjs keeps a bn128 worker pool alive; terminate it so the runner exits
after(async () => { await (globalThis as any).curve_bn128?.terminate?.(); });

const verify = (c: string, pub: bigint[], pp: bigint[]) =>
  snarkjs.groth16.verify(vkey(c), pub.map(String), unpack(pp));

test("reveal proof outputs d = sk*c0 and verifies", { skip: !has }, async () => {
  const k = randomKey();
  const card = { c0: mul(G, 99n), c1: G };
  const { proof, publicSignals } = await prover.reveal(k, card);
  const d = decryptShare(k.sk, card);
  assert.deepEqual(publicSignals, [d[0], d[1], k.pk[0], k.pk[1], card.c0[0], card.c0[1]]);
  assert.ok(await verify("reveal", publicSignals, proof));
  // tampered output must not verify
  const bad = publicSignals.slice(); bad[0] += 1n;
  assert.ok(!(await verify("reveal", bad, proof)));
});

test("share proof outputs the padded envelopes and verifies", { skip: !has }, async () => {
  const k = randomKey();
  const viewers = [randomKey().pk, randomKey().pk];
  const vpk = padViewers(viewers);
  const card = { c0: mul(G, 1234n), c1: G };
  const tag = shareTag(5n, 3);
  const { proof, publicSignals } = await prover.share(k, card, vpk, tag);
  const E = encryptShare(k, card, vpk, tag);
  assert.deepEqual(publicSignals.slice(0, 8), E.flat());
  assert.deepEqual(publicSignals.slice(8), [k.pk[0], k.pk[1], card.c0[0], card.c0[1], ...vpk.flat(), tag]);
  assert.ok(await verify("share", publicSignals, proof));
});

test("shuffle proof matches the reference shuffle and verifies", { skip: !has }, async () => {
  const keys = [randomKey(), randomKey(), randomKey()];
  const PK = aggregateKey(keys.map((k) => k.pk));
  const deck = shuffleDeck(initialDeck(), PK, makeShuffleWitness()); // non-trivial input deck
  const w = makeShuffleWitness();
  const t0 = performance.now();
  const { proof, publicSignals } = await prover.shuffle(PK, deck, w);
  console.log(`  shuffle proof: ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  const expected = flattenDeck(shuffleDeck(deck, PK, w));
  assert.deepEqual(publicSignals.slice(0, 208), expected);
  assert.deepEqual(publicSignals.slice(208, 210), PK);
  assert.deepEqual(publicSignals.slice(210), flattenDeck(deck));
  assert.ok(await verify("shuffle", publicSignals, proof));
});
