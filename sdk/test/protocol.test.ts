import { test } from "node:test";
import assert from "node:assert/strict";
import {
  randomKey, add, sub, mul, G, ZERO, eq, type Point, type KeyPair,
  initialDeck, pointToCard, cardName, type Cipher,
  aggregateKey, makeShuffleWitness, shuffleDeck, decryptShare, encryptShare, openShare,
  viewersFor, shareTag, holePositions, boardPosition, tryDecrypt, padViewers,
  evaluate7, categoryOf, padScalar,
} from "../src/index.ts";

/** Simulates the on-chain view of a hand (public sums + all private-share envelopes). */
function setupHand(n: number, handId = 7n) {
  const keys: KeyPair[] = Array.from({ length: n }, () => randomKey());
  const PK = aggregateKey(keys.map((k) => k.pk));
  let deck = initialDeck();
  for (let k = 0; k < n; k++) deck = shuffleDeck(deck, PK, makeShuffleWitness());

  // public state per position
  const pubSum = new Map<number, Point>();
  const pubMask = new Map<number, number>();
  const publish = (k: number, pos: number) => {
    if ((pubMask.get(pos) ?? 0) & (1 << k)) return;
    pubSum.set(pos, add(pubSum.get(pos) ?? ZERO, decryptShare(keys[k].sk, deck[pos])));
    pubMask.set(pos, (pubMask.get(pos) ?? 0) | (1 << k));
  };
  // private envelopes: [pos][sender] -> E per viewer (in viewersFor order)
  const envelopes = new Map<string, Point[]>();

  // deal: owners publish own share; others send private shares
  for (let i = 0; i < n; i++) {
    for (const pos of holePositions(i)) {
      publish(i, pos);
      for (let k = 0; k < n && n > 2; k++) {
        if (k === i) continue;
        const viewers = viewersFor(n, i, k);
        const E = encryptShare(keys[k], deck[pos], padViewers(viewers.map((j) => keys[j].pk)), shareTag(handId, pos));
        envelopes.set(`${pos}:${k}`, E);
      }
    }
  }

  /** What participant j can decrypt for position pos using public + its own envelopes. */
  const viewAs = (j: number, pos: number, owner: number) => {
    const priv = new Map<number, Point>();
    for (let k = 0; k < n; k++) {
      if (k === owner || k === j) continue;
      const slot = viewersFor(n, owner, k).indexOf(j);
      if (slot < 0) continue;
      const E = envelopes.get(`${pos}:${k}`)!;
      priv.set(k, openShare(keys[j], keys[k].pk, E[slot], shareTag(handId, pos)));
    }
    return tryDecrypt(deck[pos], n, pubSum.get(pos) ?? ZERO, pubMask.get(pos) ?? 0, priv, { index: j, key: keys[j] });
  };

  /** Ground truth (decrypt with every key). */
  const truth = (pos: number) =>
    pointToCard(sub(deck[pos].c1, keys.reduce((acc, k) => add(acc, decryptShare(k.sk, deck[pos])), ZERO)));

  return { keys, PK, deck, publish, pubSum, pubMask, envelopes, viewAs, truth, handId };
}

/** Everything the owner could try: public sum, own share, and opening every envelope with its own key. */
function ownerAttack(h: ReturnType<typeof setupHand>, n: number, owner: number, pos: number): number[] {
  const results: number[] = [];
  const base = h.pubSum.get(pos) ?? ZERO;
  const mask = h.pubMask.get(pos) ?? 0;
  const own = (mask & (1 << owner)) ? ZERO : decryptShare(h.keys[owner].sk, h.deck[pos]);
  results.push(pointToCard(sub(h.deck[pos].c1, add(base, own))));
  // try to "open" every envelope slot as if it were addressed to us, and combine
  let D = add(base, own);
  for (let k = 0; k < n; k++) {
    if (k === owner || (mask & (1 << k))) continue;
    const E = h.envelopes.get(`${pos}:${k}`);
    if (!E) continue;
    for (const e of E) {
      const guess = openShare(h.keys[owner], h.keys[k].pk, e, shareTag(h.handId, pos));
      results.push(pointToCard(sub(h.deck[pos].c1, add(D, guess))));
    }
    D = add(D, openShare(h.keys[owner], h.keys[k].pk, E[0], shareTag(h.handId, pos)));
  }
  results.push(pointToCard(sub(h.deck[pos].c1, D)));

  // Public-data attack: for every envelope slot, try the pad anyone could compute from public
  // values alone (e.g. if a slot's viewer key were G, S = sk_k*G = pk_k is public).
  let Dpub = add(base, own);
  for (let k = 0; k < n; k++) {
    if (k === owner || (mask & (1 << k))) continue;
    const E = h.envelopes.get(`${pos}:${k}`);
    if (!E) continue;
    const pk = h.keys[k].pk;
    let opened: Point | null = null;
    for (const e of E) {
      for (const guessS of [pk, G, ZERO]) {
        const d = sub(e, mul(G, padScalar(guessS, shareTag(h.handId, pos), pk[0])));
        results.push(pointToCard(sub(h.deck[pos].c1, add(Dpub, d))));
        if (!opened) opened = d;
      }
    }
    if (opened) Dpub = add(Dpub, opened);
  }
  results.push(pointToCard(sub(h.deck[pos].c1, Dpub)));
  // every combination of one publicly-derivable guess per missing sender
  const missing = Array.from({ length: n }, (_, k) => k).filter((k) => k !== owner && !(mask & (1 << k)));
  const guesses = missing.filter((k) => h.envelopes.has(`${pos}:${k}`)).map((k) => {
    const E = h.envelopes.get(`${pos}:${k}`)!;
    const pk = h.keys[k].pk;
    return E.map((e) => sub(e, mul(G, padScalar(pk, shareTag(h.handId, pos), pk[0]))));
  });
  const combos = (i: number, acc: Point): void => {
    if (i === guesses.length) {
      results.push(pointToCard(sub(h.deck[pos].c1, acc)));
      return;
    }
    for (const g of guesses[i]) combos(i + 1, add(acc, g));
  };
  combos(0, add(base, own));
  return results;
}

test("shuffled deck is a permutation of all 52 cards", () => {
  const h = setupHand(3);
  const seen = new Set<number>();
  for (let pos = 0; pos < 52; pos++) seen.add(h.truth(pos));
  assert.equal(seen.size, 52);
  assert.ok(!seen.has(-1));
});

for (const n of [2, 3, 4, 5, 6]) {
  test(`n=${n}: every opponent sees each hole card, the owner never does`, () => {
    const h = setupHand(n);
    for (let owner = 0; owner < n; owner++) {
      for (const pos of holePositions(owner)) {
        const real = h.truth(pos);
        for (let j = 0; j < n; j++) {
          if (j === owner) continue;
          assert.equal(h.viewAs(j, pos, owner), real, `viewer ${j} decrypts ${cardName(real)}`);
        }
        // owner: tryDecrypt with only public info fails...
        assert.equal(h.viewAs(owner, pos, owner), -1);
        // ...and no combination of envelopes opened with the owner's key reveals the real card
        for (const r of ownerAttack(h, n, owner, pos)) assert.notEqual(r, real);
      }
    }
  });
}

test("board cards need every participant's public share", () => {
  const n = 4;
  const h = setupHand(n);
  const pos = boardPosition(n, 0);
  for (let k = 0; k < n - 1; k++) h.publish(k, pos);
  assert.equal(tryDecrypt(h.deck[pos], n, h.pubSum.get(pos)!, h.pubMask.get(pos)!, new Map()), -1);
  h.publish(n - 1, pos);
  assert.equal(tryDecrypt(h.deck[pos], n, h.pubSum.get(pos)!, h.pubMask.get(pos)!, new Map()), h.truth(pos));
});

test("a folded player dumping all shares publicly does not leak an active owner's cards", () => {
  const n = 4;
  const h = setupHand(n);
  // players 2 and 3 fold and publish all their remaining shares; 0 and 1 stay active
  for (const f of [2, 3]) {
    for (let pos = 0; pos < 2 * n + 5; pos++) h.publish(f, pos);
  }
  for (const owner of [0, 1]) {
    const other = 1 - owner;
    for (const pos of holePositions(owner)) {
      const real = h.truth(pos);
      assert.equal(h.viewAs(owner, pos, owner), -1);
      for (const r of ownerAttack(h, n, owner, pos)) assert.notEqual(r, real);
      // the active opponent still sees it (private + now-public shares are not double counted)
      assert.equal(h.viewAs(other, pos, owner), real);
    }
  }
  // showdown: the other active player publishes, now everyone can decrypt
  for (const pos of holePositions(0)) {
    h.publish(1, pos);
    assert.equal(tryDecrypt(h.deck[pos], n, h.pubSum.get(pos)!, h.pubMask.get(pos)!, new Map()), h.truth(pos));
  }
});

test("private share envelope opens only for the addressed viewer", () => {
  const a = randomKey(), b = randomKey(), c = randomKey();
  const card: Cipher = { c0: mul(G, 12345n), c1: G };
  const tag = shareTag(3n, 4);
  const [E] = encryptShare(a, card, [b.pk], tag);
  const d = decryptShare(a.sk, card);
  assert.ok(eq(openShare(b, a.pk, E, tag), d));
  assert.ok(!eq(openShare(c, a.pk, E, tag), d));
  // pads are directional: b -> a for the same card uses a different pad
  const [E2] = encryptShare(b, card, [a.pk], tag);
  assert.ok(!eq(sub(E, d), sub(E2, decryptShare(b.sk, card))));
});

test("hand evaluator ranks categories correctly", () => {
  const c = (s: string) => {
    const r = "23456789TJQKA".indexOf(s[0]);
    const su = "shdc".indexOf(s[1]);
    return su * 13 + r;
  };
  const ev = (h: string) => evaluate7(h.split(" ").map(c));
  const cases: [string, string][] = [
    ["As Ks Qs Js Ts 2d 3c", "Straight flush"],
    ["5h 4h 3h 2h Ah Kd Kc", "Straight flush"],
    ["9s 9h 9d 9c 2s 3h 4d", "Four of a kind"],
    ["9s 9h 9d 2c 2s 3h 4d", "Full house"],
    ["9s 9h 9d 2c 2s 2h 4d", "Full house"],
    ["As 9s 7s 4s 2s Kd Kc", "Flush"],
    ["As 2d 3c 4h 5s Kd Qc", "Straight"],
    ["9s 9h 9d Ac 2s 3h 5d", "Three of a kind"],
    ["9s 9h 4d 4c 2s 2h Ad", "Two pair"],
    ["9s 9h 4d 5c 2s Jh Ad", "Pair"],
    ["9s 8h 4d 5c 2s Jh Ad", "High card"],
  ];
  for (const [h, cat] of cases) assert.equal(categoryOf(ev(h)), cat, h);
  assert.ok(ev("As Ad Kc Qh 2s 3d 7c") > ev("Ks Kd Ac Qh 2s 3d 7c"));
  assert.ok(ev("6s 5d 4c 3h 2s Kd Kc") > ev("As 2d 3c 4h 5s Kd Qc")); // 6-high > wheel
  assert.equal(ev("As Ad Kc Qh Js 3d 2c"), ev("Ah Ac Ks Qd Jc 4d 2s")); // kicker beyond 5 cards ignored
  assert.ok(ev("9s 9h 4d 4c 2s 2h Ad") > ev("9s 9h 4d 4c 3s 2h Kd")); // two pair kicker A > K
});
