import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence, useScroll, useSpring } from "framer-motion";
import {
  randomKey, aggregateKey, initialDeck, shuffleDeck, makeShuffleWitness, decryptShare, encryptShare,
  openShare, viewersFor, padViewers, tryDecrypt, holePositions, shareTag, cardName, add, sub, ZERO,
  pointToCard, type Point, type KeyPair, type Cipher,
} from "@sdk";
import { PlayingCard } from "../components/PlayingCard";
import { chain } from "../config";

const fade = {
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.25 },
  transition: { duration: 0.7, ease: [0.2, 0.8, 0.2, 1] },
} as const;

const HEX = "0123456789abcdef";
const randHex = (n: number) => Array.from({ length: n }, () => HEX[(Math.random() * 16) | 0]).join("");

export function HowItWorks() {
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  return (
    <main className="how">
      <motion.div className="how-progress" style={{ scaleX: progress }} />
      <HowHero />
      <Pillars />
      <Problem />
      <Step n="01" eyebrow="Keys" title="Every player brings a secret. The table key needs all of them." visual={<KeysVisual />}>
        <p>When you sit down, your wallet signs one message. From that signature the browser derives a <b>secret key</b> <code>sk</code> on the
          BabyJubJub curve and publishes only <code>pk = sk·G</code>. A zero-knowledge proof shows you really know <code>sk</code>, which stops
          anyone from choosing a malicious key that cancels the others out (a "rogue key" attack).</p>
        <p>At the start of each hand the contract adds the keys together: <code>PK = pk₁ + pk₂ + … + pkₙ</code>. Anything encrypted to
          <code> PK</code> can only be opened with help from <b>every</b> player. No single player and no server has enough to open it alone.</p>
      </Step>
      <Step n="02" eyebrow="Encryption" title="52 cards become 52 locked boxes." visual={<CipherVisual />} flip>
        <p>Each card is a point on the curve (card <i>i</i> is <code>(i+1)·G</code>). It's sealed with <b>ElGamal encryption</b> under the table key:</p>
        <div className="formula">card ⟶ ( r·G , card + r·PK )</div>
        <p>Here <code>r</code> is fresh randomness. The pair looks like random noise. The same card encrypted twice looks completely different, so
          you can't spot an ace by its ciphertext.</p>
      </Step>
      <Step n="03" eyebrow="Shuffle relay" title="Everyone shuffles. Nobody knows the order." visual={<ShuffleVisual />}>
        <p>Players take turns. Each one takes the deck, applies a <b>secret permutation</b>, re-randomizes all 52 ciphertexts, and posts the new
          deck on-chain together with a <b>Groth16 zero-knowledge proof</b>. The proof shows the new deck is the same 52 cards, reordered and
          re-sealed. Nothing is added, removed or duplicated.</p>
        <p>The contract verifies every proof before accepting the deck. To know the final order, an attacker would have to know <i>every</i>
          player's permutation. A single honest shuffler is enough.</p>
        <Stats items={[["206k", "constraints per shuffle proof"], ["~10s", "proving time in your browser"], ["418", "public inputs checked on-chain"]]} />
      </Step>
      <IndianDeal />
      <LiveLab />
      <Step n="05" eyebrow="Board & showdown" title="Public cards are unlocked in public." visual={<RevealVisual />} flip>
        <p>For the flop, turn and river every player posts a <b>decryption share</b> <code>dₖ = skₖ·c₀</code> with a small proof that it's
          correct. Once all shares are in, the contract itself computes <code>card = c₁ − Σ dₖ</code>, maps the point to one of the 52 cards
          and emits it. There's no oracle and no trusted reveal.</p>
        <p>At showdown the remaining players publish their shares for each other's hole cards. The contract decodes every hand, scores them
          with an on-chain 7-card evaluator and pays the pots, including <b>side pots</b> for all-ins and split pots for ties.</p>
      </Step>
      <Step n="06" eyebrow="Folding" title="Fold, publish, walk away safely." visual={<FoldVisual />}>
        <p>A folded player can't simply disappear: their shares are still needed for the board. So when you fold, your client posts
          <b> all</b> your remaining shares at once and you're free to leave.</p>
        <p>That's safe because each active player's hole cards still need a share from <i>another active player</i>, who keeps it private
          until showdown. As long as two players are still in the hand, nobody learns their own cards early.</p>
      </Step>
      <OnOffChain />
      <TrustModel />
      <Architecture />
      <section className="container how-cta">
        <motion.div {...fade} className="panel glow-border" style={{ padding: "48px 32px", textAlign: "center", display: "grid", gap: 18, justifyItems: "center" }}>
          <h2 className="h2">Ready to play blind?</h2>
          <p className="lead" style={{ margin: 0, maxWidth: 560 }}>Pick a table, sit down, and let the math deal.</p>
          <Link to="/" className="btn btn-primary btn-lg">Find a table →</Link>
        </motion.div>
      </section>
      <style>{howCss}</style>
    </main>
  );
}

// ------------------------------------------------------------------ hero

function HowHero() {
  const [hex, setHex] = useState(() => [randHex(24), randHex(24)]);
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setHex([randHex(24), randHex(24)]), 90);
    const t = setInterval(() => setLocked((l) => !l), 2600);
    return () => { clearInterval(id); clearInterval(t); };
  }, []);
  return (
    <section className="container how-hero">
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} style={{ display: "grid", gap: 20 }}>
        <span className="eyebrow">How it works · infrastructure</span>
        <h1 className="h1" style={{ fontSize: "clamp(42px, 6vw, 80px)" }}>
          A deck nobody can see.<br /><span className="grad-text">Not even the dealer.</span>
        </h1>
        <p className="lead" style={{ maxWidth: 620, margin: 0 }}>
          Everything about a hand lives on {chain.name}: the deck, the bets, the reveals, the payouts. Yet no card is ever readable until the
          rules say so. Here is exactly how that works, layer by layer.
        </p>
      </motion.div>
      <div className="hero-vis">
        <AnimatePresence mode="wait">
          {locked ? (
            <motion.div key="c" className="cipher-card" initial={{ rotateY: -90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} exit={{ rotateY: 90, opacity: 0 }} transition={{ duration: 0.45 }}>
              <span className="mono" style={{ color: "var(--cyan)", fontSize: 11, letterSpacing: ".14em" }}>ENCRYPTED</span>
              <div className="mono hexline">c₀ 0x{hex[0]}</div>
              <div className="mono hexline">c₁ 0x{hex[1]}</div>
              <span className="lock">🔒</span>
            </motion.div>
          ) : (
            <motion.div key="p" initial={{ rotateY: -90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} exit={{ rotateY: 90, opacity: 0 }} transition={{ duration: 0.45 }}>
              <PlayingCard card={12} width={150} />
            </motion.div>
          )}
        </AnimatePresence>
        <div className="orbit" />
        <div className="orbit o2" />
      </div>
    </section>
  );
}

function Pillars() {
  const items = [
    { t: "Nobody holds the deck", d: "The deck is encrypted to a key made of every player's secret. No server, dealer or contract can open it alone.", c: "var(--violet-2)" },
    { t: "Every step is proven", d: "Shuffles, shares and keys come with zero-knowledge proofs the contract verifies before accepting anything.", c: "var(--cyan)" },
    { t: "Your cards reach everyone but you", d: "Your opponents' key shares travel privately between them, padded so only the intended player can open them, and never to you.", c: "var(--lime)" },
  ];
  return (
    <section className="container" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, paddingBottom: 40 }}>
      {items.map((it, i) => (
        <motion.div key={it.t} {...fade} transition={{ ...fade.transition, delay: i * 0.1 }} className="panel" style={{ padding: 24 }}>
          <div style={{ width: 34, height: 3, background: it.c, borderRadius: 3, boxShadow: `0 0 16px ${it.c}` }} />
          <div className="h3" style={{ marginTop: 16, fontSize: 19 }}>{it.t}</div>
          <p className="muted" style={{ lineHeight: 1.6, fontSize: 14, marginBottom: 0 }}>{it.d}</p>
        </motion.div>
      ))}
    </section>
  );
}

function Problem() {
  return (
    <section className="container how-section">
      <motion.div {...fade} style={{ display: "grid", gap: 14, maxWidth: 760 }}>
        <span className="eyebrow">The problem</span>
        <h2 className="h2">A blockchain is a glass box.</h2>
        <p className="lead">Every byte a contract stores, and every transaction sent to it, is public forever. Put a deck in a smart contract and
          everyone can read it. "Hiding" it in a private variable doesn't help either, because storage can be read straight from the chain.</p>
        <p className="lead">So the secrecy can't come from <i>where</i> the data sits. It has to come from <b style={{ color: "var(--text)" }}>cryptography</b>.
          The chain only ever sees locked boxes, plus proofs that each box was handled honestly.</p>
      </motion.div>
      <motion.div {...fade} className="glass-box">
        {["As", "Kd", "7c", "Qh", "2s", "Jd"].map((c, i) => (
          <motion.div key={c} className="glass-item" animate={{ y: [0, -6, 0] }} transition={{ duration: 3, repeat: Infinity, delay: i * 0.3 }}>
            <span className="mono strike">{c}</span>
            <span className="mono" style={{ color: "var(--cyan)" }}>0x{randHex(6)}…</span>
          </motion.div>
        ))}
        <div className="eye">👁 everyone can read this</div>
      </motion.div>
    </section>
  );
}

// ------------------------------------------------------------------ step scaffolding

function Step({ n, eyebrow, title, children, visual, flip }: { n: string; eyebrow: string; title: string; children: ReactNode; visual: ReactNode; flip?: boolean }) {
  return (
    <section className={`container how-section step ${flip ? "flip" : ""}`}>
      <motion.div {...fade} className="step-text">
        <div className="step-n mono">{n}</div>
        <span className="eyebrow">{eyebrow}</span>
        <h2 className="h2" style={{ fontSize: "clamp(28px, 3.4vw, 44px)" }}>{title}</h2>
        <div className="prose">{children}</div>
      </motion.div>
      <motion.div {...fade} transition={{ ...fade.transition, delay: 0.15 }} className="step-vis panel">
        {visual}
      </motion.div>
    </section>
  );
}

function Stats({ items }: { items: [string, string][] }) {
  return (
    <div className="stats">
      {items.map(([v, l]) => (
        <div key={l}>
          <div className="grad-text" style={{ fontFamily: "var(--display)", fontSize: 30, fontWeight: 700 }}>{v}</div>
          <div className="muted" style={{ fontSize: 12 }}>{l}</div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ visuals

const PLAYERS = [
  { name: "Alice", color: "#a78bfa" },
  { name: "Bob", color: "#22d3ee" },
  { name: "Carol", color: "#ff3d81" },
  { name: "Dave", color: "#b8ff3c" },
];

function KeysVisual() {
  const [merged, setMerged] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setMerged((m) => !m), 2400);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="vis-center" style={{ minHeight: 320 }}>
      {PLAYERS.map((p, i) => {
        const a = (i / PLAYERS.length) * Math.PI * 2 - Math.PI / 2;
        return (
          <motion.div
            key={p.name}
            className="key-pill"
            style={{ borderColor: p.color, color: p.color }}
            animate={merged ? { x: 0, y: 0, scale: 0.6, opacity: 0.2 } : { x: Math.cos(a) * 120, y: Math.sin(a) * 110, scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 120, damping: 16 }}
          >
            pk<sub>{p.name[0]}</sub>
          </motion.div>
        );
      })}
      <motion.div className="pk-core" animate={{ scale: merged ? 1.15 : 0.9, opacity: merged ? 1 : 0.5 }} transition={{ type: "spring", stiffness: 140, damping: 14 }}>
        <span className="mono" style={{ fontSize: 22, fontWeight: 600 }}>PK</span>
        <span className="mono muted" style={{ fontSize: 10 }}>Σ pkᵢ</span>
      </motion.div>
    </div>
  );
}

function CipherVisual() {
  const [hexes, setHexes] = useState(() => Array.from({ length: 12 }, () => randHex(8)));
  const [sealed, setSealed] = useState<number[]>([]);
  useEffect(() => {
    const id = setInterval(() => setHexes((h) => h.map(() => randHex(8))), 120);
    let i = 0;
    const s = setInterval(() => {
      i = (i + 1) % 16;
      setSealed(Array.from({ length: Math.min(i, 12) }, (_, k) => k));
    }, 380);
    return () => { clearInterval(id); clearInterval(s); };
  }, []);
  const cards = [12, 25, 38, 51, 11, 24, 37, 50, 10, 23, 36, 49];
  return (
    <div className="cipher-grid">
      {cards.map((c, i) => (
        <div key={i} style={{ position: "relative", height: 74 }}>
          <AnimatePresence mode="wait">
            {sealed.includes(i) ? (
              <motion.div key="h" className="cipher-chip" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                <span className="mono">{hexes[i].slice(0, 4)}</span>
                <span className="mono">{hexes[i].slice(4)}</span>
              </motion.div>
            ) : (
              <motion.div key="c" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.8 }}>
                <PlayingCard card={c} width={52} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

function ShuffleVisual() {
  const base = [0, 1, 2, 3, 4, 5, 6, 7];
  const [order, setOrder] = useState(base);
  const [turn, setTurn] = useState(0);
  const [verified, setVerified] = useState(false);
  useEffect(() => {
    const id = setInterval(() => {
      setVerified(false);
      setOrder((o) => {
        const n = o.slice();
        for (let i = n.length - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          [n[i], n[j]] = [n[j], n[i]];
        }
        return n;
      });
      setTurn((t) => (t + 1) % PLAYERS.length);
      setTimeout(() => setVerified(true), 900);
    }, 2200);
    return () => clearInterval(id);
  }, []);
  const p = PLAYERS[turn];
  return (
    <div style={{ display: "grid", gap: 22, padding: 8 }}>
      <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
        {PLAYERS.map((q, i) => (
          <div key={q.name} className="relay-dot" style={{ borderColor: q.color, background: i === turn ? q.color : "transparent", color: i === turn ? "#000" : q.color }}>
            {q.name[0]}
          </div>
        ))}
      </div>
      <div className="shuffle-row">
        {order.map((k) => (
          <motion.div key={k} layout transition={{ type: "spring", stiffness: 200, damping: 22 }} className="shuffle-card" style={{ borderColor: p.color, boxShadow: `0 0 18px -6px ${p.color}` }}>
            <span className="mono" style={{ fontSize: 9, color: p.color }}>{randHex(4)}</span>
          </motion.div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: 10, alignItems: "center", minHeight: 28 }}>
        <span className="mono" style={{ fontSize: 13, color: p.color }}>{p.name} permutes + re-randomizes</span>
        <AnimatePresence>
          {verified && (
            <motion.span initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="tag lime">
              ✓ proof verified on-chain
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function IndianDeal() {
  const [phase, setPhase] = useState(0); // 0 owner publishes, 1 envelopes, 2 result
  useEffect(() => {
    const id = setInterval(() => setPhase((p) => (p + 1) % 3), 2600);
    return () => clearInterval(id);
  }, []);
  // node positions in a 400x320 svg
  const pos: Record<string, [number, number]> = { Alice: [200, 50], Bob: [70, 200], Carol: [200, 285], Dave: [330, 200], Chain: [200, 165] };
  const pairs: [string, string][] = [["Bob", "Carol"], ["Carol", "Bob"], ["Bob", "Dave"], ["Dave", "Bob"], ["Carol", "Dave"], ["Dave", "Carol"]];
  return (
    <section className="container how-section">
      <motion.div {...fade} style={{ display: "grid", gap: 14, maxWidth: 820 }}>
        <div className="step-n mono">04</div>
        <span className="eyebrow">The Indian deal · the heart of it</span>
        <h2 className="h2">Your card is unlocked for everyone. Except you.</h2>
        <p className="lead">A card opens when you have all <i>n</i> decryption shares. For Alice's hole card the protocol routes the shares so that every
          opponent collects all <i>n</i>, while Alice is always missing some.</p>
      </motion.div>
      <div className="deal-grid">
        <motion.div {...fade} className="panel" style={{ padding: 18 }}>
          <svg viewBox="0 0 400 330" style={{ width: "100%", height: "auto" }}>
            <defs>
              <radialGradient id="cg" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#8b5cf6" stopOpacity=".5" /><stop offset="1" stopColor="#8b5cf6" stopOpacity="0" /></radialGradient>
            </defs>
            {/* links */}
            {pairs.filter((_, i) => i % 2 === 0).map(([a, b]) => (
              <line key={a + b} x1={pos[a][0]} y1={pos[a][1]} x2={pos[b][0]} y2={pos[b][1]} stroke="rgba(255,255,255,.12)" strokeDasharray="4 6" />
            ))}
            {["Bob", "Carol", "Dave"].map((x) => (
              <line key={"a" + x} x1={pos.Alice[0]} y1={pos.Alice[1]} x2={pos[x][0]} y2={pos[x][1]} stroke="rgba(255,61,129,.18)" strokeDasharray="2 8" />
            ))}
            <line x1={pos.Alice[0]} y1={pos.Alice[1]} x2={pos.Chain[0]} y2={pos.Chain[1]} stroke="rgba(167,139,250,.5)" />
            <circle cx={pos.Chain[0]} cy={pos.Chain[1]} r="60" fill="url(#cg)" />
            {/* owner publishes */}
            {phase === 0 && (
              <motion.circle r="7" fill="#a78bfa" initial={{ cx: pos.Alice[0], cy: pos.Alice[1] }} animate={{ cx: pos.Chain[0], cy: pos.Chain[1] }} transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }} style={{ filter: "drop-shadow(0 0 6px #a78bfa)" }} />
            )}
            {/* private envelopes */}
            {phase === 1 && pairs.map(([a, b], i) => (
              <motion.g key={a + b} initial={{ x: pos[a][0], y: pos[a][1], opacity: 0 }} animate={{ x: pos[b][0], y: pos[b][1], opacity: [0, 1, 1, 0] }} transition={{ duration: 1.6, delay: i * 0.12, repeat: Infinity, repeatDelay: 0.4 }}>
                <rect x="-9" y="-6" width="18" height="12" rx="2" fill="#0b0b12" stroke={PLAYERS.find((p) => p.name === a)!.color} />
                <path d="M-9 -6 L0 1 L9 -6" fill="none" stroke={PLAYERS.find((p) => p.name === a)!.color} strokeWidth="1" />
              </motion.g>
            ))}
            {/* nodes */}
            {(["Alice", "Bob", "Carol", "Dave"] as const).map((nm) => {
              const c = PLAYERS.find((p) => p.name === nm)!.color;
              return (
                <g key={nm}>
                  <circle cx={pos[nm][0]} cy={pos[nm][1]} r="26" fill="#07070c" stroke={c} strokeWidth="2" />
                  <text x={pos[nm][0]} y={pos[nm][1] + 5} textAnchor="middle" fill={c} fontFamily="Space Grotesk" fontWeight="700" fontSize="15">{nm[0]}</text>
                  <text x={pos[nm][0]} y={pos[nm][1] + 44} textAnchor="middle" fill="#8b8b9c" fontFamily="JetBrains Mono" fontSize="11">{nm}</text>
                </g>
              );
            })}
            <g>
              <rect x={pos.Chain[0] - 38} y={pos.Chain[1] - 15} width="76" height="30" rx="8" fill="#0b0b12" stroke="rgba(255,255,255,.2)" />
              <text x={pos.Chain[0]} y={pos.Chain[1] + 5} textAnchor="middle" fill="#f5f5f7" fontFamily="JetBrains Mono" fontSize="11">on-chain</text>
            </g>
            {phase === 2 && (
              <>
                {(["Bob", "Carol", "Dave"] as const).map((nm) => (
                  <motion.text key={nm} x={pos[nm][0] + 30} y={pos[nm][1] - 22} fill="#b8ff3c" fontSize="12" fontFamily="JetBrains Mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>A♠ ✓</motion.text>
                ))}
                <motion.text x={pos.Alice[0] + 34} y={pos.Alice[1] + 4} fill="#ff3d81" fontSize="13" fontFamily="JetBrains Mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>? ✗</motion.text>
              </>
            )}
          </svg>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            {["Alice publishes her share", "Opponents swap padded shares", "Everyone but Alice decrypts"].map((t, i) => (
              <span key={t} className={`tag ${phase === i ? "cyan" : ""}`}>{i + 1}. {t}</span>
            ))}
          </div>
        </motion.div>
        <motion.div {...fade} transition={{ ...fade.transition, delay: 0.1 }} className="prose" style={{ alignSelf: "center" }}>
          <ol className="deal-steps">
            <li><b>Alice's own share goes public.</b> Her share <code>d_A</code> for her own card is posted on-chain with a proof. That's safe because
              she can't use it alone.</li>
            <li><b>Opponents exchange theirs privately.</b> Bob sends his share <code>d_B</code> to Carol and to Dave, but never to Alice. Each copy is
              one-time-padded with a secret only that pair shares (a Diffie-Hellman handshake):
              <div className="formula small">E = d_B + Poseidon(ECDH(sk_B, pk_C), hand, card)·G</div>
              A zero-knowledge proof shows the padded share is correct without revealing it. The envelope is posted on-chain as an event, so
              there are no side channels to trust.</li>
            <li><b>Result.</b> Bob, Carol and Dave each hold all four shares, so they see Alice's card. Alice holds only her own plus envelopes
              she can't open, so she sees <span style={{ color: "var(--lime)" }}>?</span>.</li>
          </ol>
          <p className="muted" style={{ fontSize: 14 }}>Heads-up is even simpler: Alice publishes her share and her single opponent adds their own
            key. No envelopes needed.</p>
        </motion.div>
      </div>
    </section>
  );
}

function RevealVisual() {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setK((x) => (x + 1) % 6), 900);
    return () => clearInterval(id);
  }, []);
  return (
    <div style={{ display: "grid", gap: 18, justifyItems: "center", padding: 10 }}>
      <div style={{ display: "flex", gap: 10 }}>
        {PLAYERS.map((p, i) => (
          <motion.div key={p.name} className="share-chip" animate={{ opacity: i < k ? 1 : 0.25, y: i < k ? 0 : 8 }} style={{ borderColor: p.color, color: p.color }}>
            d<sub>{p.name[0]}</sub>
          </motion.div>
        ))}
      </div>
      <div className="formula small">card = c₁ − (d_A + d_B + d_C + d_D)</div>
      <div style={{ height: 120, display: "grid", placeItems: "center" }}>
        <AnimatePresence mode="wait">
          {k >= 4 ? (
            <motion.div key="open" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
              <PlayingCard card={22} width={76} />
            </motion.div>
          ) : (
            <motion.div key="closed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <PlayingCard card={-1} width={76} encrypted />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <span className="mono muted" style={{ fontSize: 12 }}>decoded by the contract · emitted as CardRevealed</span>
    </div>
  );
}

function FoldVisual() {
  return (
    <div style={{ display: "grid", gap: 14, padding: 8 }}>
      {[
        { who: "Carol (folded)", what: "publishes every remaining share", tone: "pink", ok: "free to leave" },
        { who: "Alice (active)", what: "still needs Bob's private share", tone: "violet", ok: "can't see own cards" },
        { who: "Bob (active)", what: "still needs Alice's private share", tone: "cyan", ok: "can't see own cards" },
      ].map((r, i) => (
        <motion.div key={r.who} {...fade} transition={{ ...fade.transition, delay: i * 0.15 }} className="fold-row">
          <span className={`tag ${r.tone}`}>{r.who}</span>
          <span className="muted" style={{ fontSize: 13 }}>{r.what}</span>
          <span className="mono" style={{ fontSize: 12, marginLeft: "auto", color: "var(--lime)" }}>{r.ok}</span>
        </motion.div>
      ))}
      <div className="muted" style={{ fontSize: 12, textAlign: "center", marginTop: 6 }}>Miss a deadline instead, and the hand is refunded and you're slashed 10 big blinds.</div>
    </div>
  );
}

// ------------------------------------------------------------------ live lab

interface LabResult {
  names: string[];
  hole: number[][];
  grid: (number | null)[][][]; // viewer -> owner -> [card0, card1] (null = can't)
  cipher: string[];
  ms: number;
}

function runLab(n: number): LabResult {
  const t0 = performance.now();
  const names = ["Alice", "Bob", "Carol", "Dave"].slice(0, n);
  const keys: KeyPair[] = names.map(() => randomKey());
  const PK = aggregateKey(keys.map((k) => k.pk));
  let deck: Cipher[] = initialDeck();
  for (let k = 0; k < n; k++) deck = shuffleDeck(deck, PK, makeShuffleWitness());
  const hand = 1n;
  const pub = new Map<number, Point>();
  const env = new Map<string, Point[]>();
  for (let i = 0; i < n; i++) {
    for (const pos of holePositions(i)) {
      pub.set(pos, decryptShare(keys[i].sk, deck[pos]));
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        env.set(`${pos}:${k}`, encryptShare(keys[k], deck[pos], padViewers(viewersFor(n, i, k).map((j) => keys[j].pk)), shareTag(hand, pos)));
      }
    }
  }
  const truth = (pos: number) => pointToCard(sub(deck[pos].c1, keys.reduce((a, k) => add(a, decryptShare(k.sk, deck[pos])), ZERO)));
  const grid = names.map((_, j) =>
    names.map((_, owner) =>
      holePositions(owner).map((pos) => {
        const priv = new Map<number, Point>();
        for (let k = 0; k < n; k++) {
          if (k === owner || k === j) continue;
          const slot = viewersFor(n, owner, k).indexOf(j);
          if (slot >= 0) priv.set(k, openShare(keys[j], keys[k].pk, env.get(`${pos}:${k}`)![slot], shareTag(hand, pos)));
        }
        const c = tryDecrypt(deck[pos], n, pub.get(pos)!, 1 << owner, priv, { index: j, key: keys[j] });
        return c >= 0 ? c : null;
      }),
    ),
  );
  const hole = names.map((_, i) => holePositions(i).map(truth));
  const cipher = names.map((_, i) => "0x" + deck[2 * i].c1[0].toString(16).slice(0, 16) + "…");
  return { names, hole, grid, cipher, ms: performance.now() - t0 };
}

function LiveLab() {
  const [n, setN] = useState(3);
  const [res, setRes] = useState<LabResult | null>(null);
  const [busy, setBusy] = useState(false);
  const go = () => {
    setBusy(true);
    setTimeout(() => {
      setRes(runLab(n));
      setBusy(false);
    }, 30);
  };
  return (
    <section className="container how-section">
      <motion.div {...fade} className="panel glow-border lab">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "end" }}>
          <div style={{ display: "grid", gap: 8, maxWidth: 620 }}>
            <span className="eyebrow">Live lab · runs in your browser</span>
            <h3 className="h2" style={{ fontSize: "clamp(26px, 3vw, 38px)" }}>Try the real math.</h3>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>This uses the same SDK as the table: real keys, n shuffles of all 52 cards, real share
              envelopes. It skips only the proofs. Then each player tries to decrypt every hole card.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {[2, 3, 4].map((k) => (
              <button key={k} className={`btn btn-sm ${k === n ? "btn-primary" : ""}`} onClick={() => setN(k)}>{k} players</button>
            ))}
            <button className="btn btn-primary" onClick={go} disabled={busy}>{busy ? <span className="spinner" /> : "Shuffle & deal"}</button>
          </div>
        </div>
        {res && (
          <motion.div key={res.ms} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} style={{ marginTop: 26, overflowX: "auto" }}>
            <table className="lab-table">
              <thead>
                <tr>
                  <th className="muted">viewer ↓ · owner →</th>
                  {res.names.map((o, i) => (
                    <th key={o}>
                      <div>{o}'s cards</div>
                      <div className="mono muted" style={{ fontSize: 10, fontWeight: 400 }}>{res.cipher[i]}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {res.names.map((v, j) => (
                  <tr key={v}>
                    <td style={{ fontWeight: 600 }}>{v}</td>
                    {res.names.map((o, i) => (
                      <td key={o}>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          {res.grid[j][i].map((c, k) => (
                            <PlayingCard key={k} card={c ?? -1} mine={c === null} width={40} delay={(j * res.names.length + i) * 0.04} />
                          ))}
                          <span className="mono" style={{ fontSize: 11, color: i === j ? "var(--pink)" : "var(--lime)" }}>
                            {i === j ? "can't decrypt" : res.grid[j][i].every((c, k) => c === res.hole[i][k]) ? "✓ correct" : "✗"}
                          </span>
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mono muted" style={{ fontSize: 12, marginTop: 12 }}>
              computed in {res.ms.toFixed(0)} ms · true hands: {res.names.map((nm, i) => `${nm} ${res.hole[i].map(cardName).join(" ")}`).join(" · ")}
            </div>
          </motion.div>
        )}
      </motion.div>
    </section>
  );
}

// ------------------------------------------------------------------ on/off chain, trust, architecture

function OnOffChain() {
  const rows: [string, string, string][] = [
    ["Encrypted deck (52 ciphertexts)", "on-chain", "Posted with every shuffle, verified by proof"],
    ["Shuffle permutation & randomness", "your browser only", "Never leaves the device"],
    ["Your card key (sk)", "your browser only", "Re-derived from a wallet signature"],
    ["Your public share of your own cards", "on-chain", "Useless to you alone"],
    ["Opponents' shares of your cards", "on-chain, padded", "Only the addressed player can open each one"],
    ["Board cards", "on-chain, decoded by the contract", "Once every share is in"],
    ["Bets, pots, side pots, payouts", "on-chain", "Enforced by the contract, real testnet ETH"],
    ["Proof generation", "your browser (Web Worker)", "Groth16 via snarkjs, ~0.4–10 s"],
    ["Proof verification", "on-chain", "BN254 pairing precompile"],
  ];
  return (
    <section className="container how-section">
      <motion.div {...fade} style={{ display: "grid", gap: 12, maxWidth: 720, marginBottom: 26 }}>
        <span className="eyebrow">What lives where</span>
        <h2 className="h2">On-chain vs. off-chain</h2>
        <p className="lead" style={{ margin: 0 }}>There's no game server. Your browser is your dealer, and the contract is the referee that checks the math.</p>
      </motion.div>
      <div className="where">
        {rows.map(([what, where, note], i) => (
          <motion.div key={what} className="where-row" initial={{ opacity: 0, x: -16 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }}>
            <span>{what}</span>
            <span className={`tag ${where.startsWith("on-chain") ? "cyan" : "violet"}`}>{where}</span>
            <span className="muted" style={{ fontSize: 13 }}>{note}</span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function TrustModel() {
  const good = [
    "No dealer, server or contract can see a card before the rules allow it.",
    "A cheating shuffle, fake share or rogue key is rejected on-chain. The proof won't verify.",
    "One honest shuffler is enough to make the deck order unpredictable.",
    "Stalling is punished: missed deadlines refund the hand and slash the staller.",
    "Bets and pots are custodied and paid out by the contract, never by a person.",
  ];
  const limits = [
    "Collusion is out of reach of any protocol: an opponent can tell you your cards over Discord. Same as at a real table.",
    "The Groth16 setup uses the public PSE powers-of-tau plus a single local phase-2 contribution. That's fine for a testnet; real money needs a multi-party ceremony.",
    "Your card key lives in this browser (localStorage) for convenience. Anyone with access to your device during a hand could read it.",
    "Your session key holds a little ETH for gas so the game can run without wallet popups.",
  ];
  return (
    <section className="container how-section trust">
      <motion.div {...fade} className="panel" style={{ padding: 28 }}>
        <span className="eyebrow" style={{ color: "var(--lime)" }}>Guarantees</span>
        <ul className="list">{good.map((g) => <li key={g}>{g}</li>)}</ul>
      </motion.div>
      <motion.div {...fade} transition={{ ...fade.transition, delay: 0.1 }} className="panel" style={{ padding: 28 }}>
        <span className="eyebrow" style={{ color: "var(--pink)" }}>Honest limits</span>
        <ul className="list warn">{limits.map((g) => <li key={g}>{g}</li>)}</ul>
      </motion.div>
    </section>
  );
}

function Architecture() {
  return (
    <section className="container how-section">
      <motion.div {...fade} style={{ display: "grid", gap: 12, maxWidth: 720, marginBottom: 26 }}>
        <span className="eyebrow">Architecture</span>
        <h2 className="h2">The stack</h2>
      </motion.div>
      <motion.div {...fade} className="panel arch">
        <div className="arch-col">
          <div className="arch-title">Your browser</div>
          {["Wallet (sign once, buy-in)", "Session key (auto-signs game txs)", "Card key sk (BabyJubJub)", "SDK: deck, shares, decryption", "snarkjs Web Worker (proofs)"].map((x) => <div key={x} className="arch-box">{x}</div>)}
        </div>
        <div className="arch-wire">
          {[0, 1, 2].map((i) => (
            <motion.div key={i} className="packet" animate={{ x: ["0%", "100%"], opacity: [0, 1, 0] }} transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.6, ease: "easeInOut" }} />
          ))}
          <span className="mono muted" style={{ fontSize: 11 }}>txs + proofs →</span>
          <span className="mono muted" style={{ fontSize: 11 }}>← state + events</span>
        </div>
        <div className="arch-col">
          <div className="arch-title">{chain.name}</div>
          {["IndianPoker.sol: tables, betting, side pots, timeouts", "ShuffleVerifier: Groth16, 418 inputs", "RevealVerifier: decryption shares", "ShareVerifier: padded private shares", "HandEvaluator + BabyJubJub libs"].map((x) => <div key={x} className="arch-box chain">{x}</div>)}
        </div>
      </motion.div>
      <motion.div {...fade}>
        <Stats items={[["3", "Groth16 circuits"], ["2–6", "players per table"], ["~10ms", "MegaETH mini-blocks"], ["0", "trusted dealers"]]} />
      </motion.div>
    </section>
  );
}

// ------------------------------------------------------------------ styles

const howCss = `
.how { padding-bottom: 80px; }
.how-progress { position: fixed; left: 0; right: 0; top: 68px; height: 2px; background: var(--grad); transform-origin: 0 50%; z-index: 60; box-shadow: 0 0 12px var(--cyan); }
.how-hero { display: grid; grid-template-columns: 1.2fr .8fr; gap: 40px; align-items: center; padding: 80px 0 60px; }
.hero-vis { position: relative; height: 340px; display: grid; place-items: center; perspective: 900px; }
.cipher-card { width: 150px; height: 210px; border-radius: 20px; background: #07070d; border: 1px solid rgba(34,211,238,.5); box-shadow: 0 0 60px -10px rgba(34,211,238,.5); display: grid; align-content: center; justify-items: center; gap: 10px; padding: 12px; position: relative; }
.hexline { font-size: 9px; color: var(--violet-2); word-break: break-all; text-align: center; }
.lock { font-size: 26px; }
.orbit { position: absolute; width: 300px; height: 300px; border-radius: 50%; border: 1px dashed rgba(139,92,246,.35); animation: spin 24s linear infinite; }
.orbit.o2 { width: 220px; height: 220px; border-color: rgba(34,211,238,.25); animation-duration: 16s; animation-direction: reverse; }
.how-section { padding: 70px 0; }
.step { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; }
.step.flip .step-text { order: 2; }
.step-text { display: grid; gap: 14px; }
.step-n { font-size: 13px; color: var(--dim); }
.step-vis { padding: 26px; min-height: 340px; display: grid; align-items: center; overflow: hidden; }
.prose { color: var(--muted); line-height: 1.75; font-size: 16px; }
.prose b { color: var(--text); font-weight: 600; }
.prose code, .deal-steps code { font-family: var(--mono); font-size: .88em; color: var(--violet-2); background: rgba(139,92,246,.1); padding: 1px 6px; border-radius: 6px; }
.formula { font-family: var(--mono); font-size: 18px; padding: 16px 18px; border-radius: 14px; background: rgba(0,0,0,.6); border: 1px solid var(--line-2); color: var(--cyan); text-align: center; margin: 8px 0; }
.formula.small { font-size: 13px; padding: 10px 12px; color: var(--violet-2); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 16px; margin-top: 18px; }
.vis-center { position: relative; display: grid; place-items: center; }
.key-pill { position: absolute; padding: 10px 16px; border-radius: 999px; border: 1.5px solid; background: #07070c; font-family: var(--mono); font-weight: 600; }
.pk-core { width: 110px; height: 110px; border-radius: 50%; display: grid; place-content: center; justify-items: center; background: radial-gradient(circle, rgba(139,92,246,.35), rgba(34,211,238,.1) 60%, transparent 70%); border: 1.5px solid rgba(139,92,246,.6); box-shadow: 0 0 60px -10px rgba(139,92,246,.8); }
.cipher-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; justify-items: center; }
.cipher-chip { width: 52px; height: 73px; border-radius: 8px; background: #07070d; border: 1px solid rgba(34,211,238,.45); display: grid; place-content: center; font-size: 10px; color: var(--cyan); text-align: center; box-shadow: 0 0 18px -8px var(--cyan); }
.relay-dot { width: 34px; height: 34px; border-radius: 50%; border: 1.5px solid; display: grid; place-items: center; font-weight: 700; transition: all .3s; }
.shuffle-row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.shuffle-card { width: 44px; height: 62px; border-radius: 8px; border: 1.5px solid; background: #07070d; display: grid; place-items: center; }
.deal-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 28px; margin-top: 30px; align-items: start; }
.deal-steps { padding-left: 20px; display: grid; gap: 16px; margin: 0; }
.deal-steps li { color: var(--muted); line-height: 1.7; }
.deal-steps li b { color: var(--text); }
.share-chip { padding: 8px 14px; border-radius: 10px; border: 1.5px solid; font-family: var(--mono); font-weight: 600; background: #07070c; }
.fold-row { display: flex; gap: 12px; align-items: center; padding: 12px 14px; border-radius: 12px; background: rgba(255,255,255,.03); border: 1px solid var(--line); flex-wrap: wrap; }
.lab { padding: 30px; }
.lab-table { border-collapse: separate; border-spacing: 0 8px; width: 100%; min-width: 560px; }
.lab-table th { text-align: left; font-size: 13px; font-weight: 600; padding: 0 12px 6px; }
.lab-table td { padding: 10px 12px; background: rgba(255,255,255,.025); }
.lab-table td:first-child { border-radius: 12px 0 0 12px; }
.lab-table td:last-child { border-radius: 0 12px 12px 0; }
.where { display: grid; gap: 8px; }
.where-row { display: grid; grid-template-columns: 1.2fr auto 1fr; gap: 16px; align-items: center; padding: 14px 18px; border-radius: 14px; background: rgba(255,255,255,.025); border: 1px solid var(--line); font-size: 14px; }
.trust { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.list { margin: 16px 0 0; padding: 0; list-style: none; display: grid; gap: 12px; }
.list li { position: relative; padding-left: 26px; color: var(--muted); line-height: 1.6; font-size: 14px; }
.list li::before { content: "✓"; position: absolute; left: 0; color: var(--lime); font-weight: 700; }
.list.warn li::before { content: "!"; color: var(--pink); left: 6px; }
.arch { display: grid; grid-template-columns: 1fr 160px 1fr; gap: 20px; padding: 28px; align-items: center; }
.arch-col { display: grid; gap: 10px; }
.arch-title { font-family: var(--display); font-weight: 600; font-size: 18px; margin-bottom: 4px; }
.arch-box { padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(139,92,246,.35); background: rgba(139,92,246,.06); font-size: 13px; }
.arch-box.chain { border-color: rgba(34,211,238,.35); background: rgba(34,211,238,.05); }
.arch-wire { position: relative; height: 100%; min-height: 120px; display: grid; align-content: center; justify-items: center; gap: 8px; }
.arch-wire::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: linear-gradient(90deg, rgba(139,92,246,.6), rgba(34,211,238,.6)); }
.packet { position: absolute; left: 0; top: calc(50% - 4px); width: 8px; height: 8px; border-radius: 50%; background: var(--cyan); box-shadow: 0 0 12px var(--cyan); }
.glass-box { margin-top: 30px; position: relative; display: flex; gap: 12px; flex-wrap: wrap; padding: 26px; border-radius: 20px; border: 1px solid rgba(255,255,255,.12); background: linear-gradient(180deg, rgba(255,255,255,.04), rgba(255,255,255,.01)); }
.glass-item { display: grid; gap: 4px; padding: 12px 16px; border-radius: 12px; background: rgba(0,0,0,.5); border: 1px solid var(--line); }
.strike { text-decoration: line-through; color: var(--pink); }
.eye { position: absolute; right: 18px; top: -12px; font-size: 12px; padding: 4px 10px; border-radius: 999px; background: #000; border: 1px solid rgba(255,61,129,.4); color: var(--pink); }
.how-cta { padding-top: 40px; }
@media (max-width: 900px) {
  .how-hero, .step, .deal-grid, .trust, .arch { grid-template-columns: 1fr; }
  .step.flip .step-text { order: 0; }
  .hero-vis { height: 260px; }
  .where-row { grid-template-columns: 1fr; gap: 6px; }
  .arch-wire { min-height: 60px; }
  .cipher-grid { grid-template-columns: repeat(4, 1fr); }
}
`;
