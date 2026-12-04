// Groth16 proving off the main thread. Receives {id, circuit, input}, returns {id, proof, publicSignals}.
// Large proving keys (shuffle.zkey, ~110MB) are served as <25MB parts listed in
// circuits/manifest.json so any static host can serve them; they're joined here in memory.
// @ts-ignore - snarkjs ships no types
import * as snarkjs from "snarkjs";

const base = `${self.location.origin}/circuits/`;
const zkeys = new Map<string, Promise<string | { type: "mem"; data: Uint8Array }>>();
let manifest: Promise<Record<string, string[]>> | null = null;

function getManifest() {
  manifest ??= fetch(`${base}manifest.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return manifest;
}

function zkeyFor(circuit: string) {
  if (!zkeys.has(circuit)) {
    zkeys.set(
      circuit,
      getManifest().then(async (m) => {
        const parts = m[circuit];
        if (!parts?.length) return `${base}${circuit}.zkey`;
        const bufs = await Promise.all(parts.map((p) => fetch(base + p).then((r) => {
          if (!r.ok) throw new Error(`failed to load ${p}`);
          return r.arrayBuffer();
        })));
        const total = bufs.reduce((a, b) => a + b.byteLength, 0);
        const data = new Uint8Array(total);
        let off = 0;
        for (const b of bufs) {
          data.set(new Uint8Array(b), off);
          off += b.byteLength;
        }
        return { type: "mem" as const, data };
      }),
    );
  }
  return zkeys.get(circuit)!;
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, circuit, input } = ev.data;
  try {
    const zkey = await zkeyFor(circuit);
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, `${base}${circuit}.wasm`, zkey);
    const packed = [
      proof.pi_a[0], proof.pi_a[1],
      proof.pi_b[0][1], proof.pi_b[0][0],
      proof.pi_b[1][1], proof.pi_b[1][0],
      proof.pi_c[0], proof.pi_c[1],
    ];
    (self as any).postMessage({ id, proof: packed, publicSignals });
  } catch (e: any) {
    zkeys.delete(circuit); // allow a retry after a network hiccup
    (self as any).postMessage({ id, error: e?.message ?? String(e) });
  }
};
