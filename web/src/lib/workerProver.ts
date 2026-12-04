// ProverLike implementation that runs snarkjs inside a Web Worker.
import type { ProverLike, Point, KeyPair, Cipher, ShuffleWitness, ProofResult } from "@sdk";
import { flattenDeck } from "@sdk";

type Pending = { resolve: (r: ProofResult) => void; reject: (e: Error) => void };

const str = (v: unknown): unknown =>
  typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(str) : v;

export class WorkerProver implements ProverLike {
  private worker: Worker;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  onProgress?: (circuit: string, busy: boolean) => void;

  constructor() {
    this.worker = new Worker(new URL("./prover.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev) => {
      const { id, proof, publicSignals, error } = ev.data;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (error) p.reject(new Error(error));
      else p.resolve({ proof: proof.map(BigInt), publicSignals: publicSignals.map(BigInt) });
    };
  }

  private prove(circuit: string, input: Record<string, unknown>): Promise<ProofResult> {
    const id = this.nextId++;
    const inp: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) inp[k] = str(v);
    this.onProgress?.(circuit, true);
    return new Promise<ProofResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, circuit, input: inp });
    }).finally(() => this.onProgress?.(circuit, false));
  }

  shuffle(pk: Point, deck: Cipher[], w: ShuffleWitness) {
    return this.prove("shuffle", { pk, X: flattenDeck(deck), A: w.A, R: w.R });
  }
  reveal(key: KeyPair, c: Cipher) {
    return this.prove("reveal", { sk: key.sk, pk: key.pk, c0: c.c0 });
  }
  share(key: KeyPair, c: Cipher, viewerPks: Point[], tag: bigint) {
    return this.prove("share", { sk: key.sk, pk: key.pk, c0: c.c0, vpk: viewerPks, tag });
  }

  terminate() {
    this.worker.terminate();
  }
}

let shared: WorkerProver | null = null;
export const getProver = () => (shared ??= new WorkerProver());
