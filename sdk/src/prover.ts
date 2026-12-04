// Groth16 proving wrappers (snarkjs). Works in Node (file paths) and in the browser (URLs).
// @ts-ignore - snarkjs ships no types
import * as snarkjs from "snarkjs";
import type { Point, KeyPair } from "./curve.ts";
import type { Cipher } from "./cards.ts";
import { flattenDeck } from "./cards.ts";
import type { ShuffleWitness } from "./protocol.ts";

export type CircuitName = "shuffle" | "reveal" | "share";

/** Resolves a circuit to its wasm + zkey location (path or URL). */
export type ArtifactResolver = (c: CircuitName) => { wasm: string; zkey: string };

/** Proof packed for the Solidity verifiers: [a0, a1, b00, b01, b10, b11, c0, c1] (b already swapped). */
export type PackedProof = bigint[];

export interface ProofResult {
  proof: PackedProof;
  publicSignals: bigint[];
}

const toB = (x: string) => BigInt(x);

export function packProof(p: any): PackedProof {
  return [
    toB(p.pi_a[0]), toB(p.pi_a[1]),
    toB(p.pi_b[0][1]), toB(p.pi_b[0][0]),
    toB(p.pi_b[1][1]), toB(p.pi_b[1][0]),
    toB(p.pi_c[0]), toB(p.pi_c[1]),
  ];
}

const str = (v: unknown): unknown =>
  typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(str) : v;

export class Prover {
  private resolve: ArtifactResolver;
  constructor(resolve: ArtifactResolver) {
    this.resolve = resolve;
  }

  async prove(circuit: CircuitName, input: Record<string, unknown>): Promise<ProofResult> {
    const { wasm, zkey } = this.resolve(circuit);
    const inp: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) inp[k] = str(v);
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(inp, wasm, zkey);
    return { proof: packProof(proof), publicSignals: (publicSignals as string[]).map(toB) };
  }

  /** Public signals: Y[208], pk[2], X[208]. */
  shuffle(pk: Point, deck: Cipher[], w: ShuffleWitness) {
    return this.prove("shuffle", { pk, X: flattenDeck(deck), A: w.A, R: w.R });
  }

  /** Public signals: d[2], pk[2], c0[2]. */
  reveal(key: KeyPair, c: Cipher) {
    return this.prove("reveal", { sk: key.sk, pk: key.pk, c0: c.c0 });
  }

  /** Public signals: E[4][2], pk[2], c0[2], vpk[4][2], tag. `viewerPks` must already be padded. */
  share(key: KeyPair, c: Cipher, viewerPks: Point[], tag: bigint) {
    return this.prove("share", { sk: key.sk, pk: key.pk, c0: c.c0, vpk: viewerPks, tag });
  }
}

export async function verify(vkey: unknown, publicSignals: bigint[], proof: any) {
  return snarkjs.groth16.verify(vkey, publicSignals.map(String), proof);
}
