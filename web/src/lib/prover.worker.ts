// Groth16 proving off the main thread. Receives {id, circuit, input}, returns {id, proof, publicSignals}.
// @ts-ignore - snarkjs ships no types
import * as snarkjs from "snarkjs";

const base = `${self.location.origin}/circuits/`;

self.onmessage = async (ev: MessageEvent) => {
  const { id, circuit, input } = ev.data;
  try {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, `${base}${circuit}.wasm`, `${base}${circuit}.zkey`);
    const packed = [
      proof.pi_a[0], proof.pi_a[1],
      proof.pi_b[0][1], proof.pi_b[0][0],
      proof.pi_b[1][1], proof.pi_b[1][0],
      proof.pi_c[0], proof.pi_c[1],
    ];
    (self as any).postMessage({ id, proof: packed, publicSignals });
  } catch (e: any) {
    (self as any).postMessage({ id, error: e?.message ?? String(e) });
  }
};
