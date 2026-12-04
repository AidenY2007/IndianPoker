import { test } from "node:test";
import assert from "node:assert/strict";
import { mulPointEscalar, addPoint, Base8, subOrder, r } from "@zk-kit/baby-jubjub";
import { mul, add, G, randomScalar, SUB_ORDER, R_FIELD, onCurve, sub, ZERO, eq } from "../src/curve.ts";

test("constants match the reference implementation", () => {
  assert.equal(SUB_ORDER, subOrder);
  assert.equal(R_FIELD, r);
  assert.deepEqual(G, [Base8[0], Base8[1]]);
});

test("mul/add agree with @zk-kit/baby-jubjub", () => {
  for (let i = 0; i < 10; i++) {
    const k = randomScalar();
    const ours = mul(G, k);
    assert.deepEqual(ours, mulPointEscalar(Base8, k));
    assert.ok(onCurve(ours));
    const q = mul(G, randomScalar());
    assert.deepEqual(add(ours, q), addPoint(ours, q));
    assert.deepEqual(mul(q, k), mulPointEscalar(q, k));
    assert.ok(eq(sub(add(ours, q), q), ours));
  }
  assert.ok(eq(mul(G, SUB_ORDER), ZERO));
});
