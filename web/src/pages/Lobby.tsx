import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { usePublicClient, useWriteContract, useAccount } from "wagmi";
import { parseEther, parseEventLogs } from "viem";
import { indianPokerAbi } from "@sdk";
import { POKER_ADDRESS, chain, FAUCET } from "../config";
import { PlayingCard } from "../components/PlayingCard";
import { ConnectButton } from "../components/Nav";
import { Modal, eth, useToast, errMsg, Avatar } from "../components/ui";

const PHASES = ["Waiting", "Shuffling", "Dealing", "Preflop", "Flop", "Flop", "Turn", "Turn", "River", "River", "Showdown", "Between hands"];

function useTables() {
  const client = usePublicClient({ chainId: chain.id });
  return useQuery({
    queryKey: ["tables", POKER_ADDRESS],
    enabled: !!client && !!POKER_ADDRESS,
    refetchInterval: 4000,
    queryFn: async () => {
      const count = (await client!.readContract({ address: POKER_ADDRESS!, abi: indianPokerAbi, functionName: "tableCount" })) as bigint;
      const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
      const rows = await Promise.all(
        ids.map(async (id) => {
          const [t, seats] = (await client!.readContract({ address: POKER_ADDRESS!, abi: indianPokerAbi, functionName: "getTable", args: [id] })) as any;
          let phase = 0;
          if (t.handId > 0n) {
            const h = (await client!.readContract({ address: POKER_ADDRESS!, abi: indianPokerAbi, functionName: "getHand", args: [t.handId] })) as any;
            phase = Number(h.phase);
          }
          const occupied = (seats as any[]).slice(0, Number(t.cfg.maxPlayers)).filter((s) => s.occupied);
          return { id, t, occupied, phase };
        }),
      );
      return rows.reverse();
    },
  });
}

export function Lobby() {
  const tables = useTables();
  const [creating, setCreating] = useState(false);

  return (
    <main>
      <Hero />
      <section className="container" style={{ padding: "40px 0 120px" }}>
        <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
          <div>
            <div className="eyebrow">Live on {chain.name}</div>
            <h2 className="h2" style={{ marginTop: 8 }}>Tables</h2>
          </div>
          <button className="btn" onClick={() => setCreating(true)} disabled={!POKER_ADDRESS}>
            + New table
          </button>
        </div>

        {!POKER_ADDRESS && <NotDeployed />}

        {POKER_ADDRESS && tables.isLoading && <div className="muted">Loading tables…</div>}
        {tables.error && <div className="panel" style={{ padding: 20, color: "var(--pink)" }}>Couldn't load tables: {errMsg(tables.error)}</div>}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: 16 }}>
          {tables.data?.map((row, i) => (
            <motion.div key={String(row.id)} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <Link to={`/table/${row.id}`} className="panel glow-border table-card" style={{ display: "block", padding: 22, transition: "transform .2s" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="mono muted" style={{ fontSize: 12 }}>#{String(row.id)}</span>
                  <span className={`tag ${row.phase > 0 && row.phase < 11 ? "lime" : ""}`}>
                    {row.phase > 0 && row.phase < 11 && <span className="dot" style={{ width: 6, height: 6 }} />}
                    {row.phase > 0 && row.phase < 11 ? PHASES[row.phase] : row.occupied.length >= 2 ? "Between hands" : "Open"}
                  </span>
                </div>
                <div className="h3" style={{ marginTop: 14 }}>{row.t.name}</div>
                <div className="mono" style={{ marginTop: 6, color: "var(--violet-2)", fontSize: 14 }}>
                  {eth(row.t.cfg.smallBlind)}/{eth(row.t.cfg.bigBlind)} ETH
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 22 }}>
                  <div style={{ display: "flex" }}>
                    {Array.from({ length: Number(row.t.cfg.maxPlayers) }).map((_, k) => {
                      const s = row.occupied[k];
                      return (
                        <div key={k} style={{ marginLeft: k ? -8 : 0 }}>
                          {s ? <Avatar addr={s.owner} size={26} /> : <div style={{ width: 26, height: 26, borderRadius: "50%", border: "1.5px dashed rgba(255,255,255,.18)", background: "#000" }} />}
                        </div>
                      );
                    })}
                  </div>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {row.occupied.length}/{Number(row.t.cfg.maxPlayers)} · buy-in {eth(row.t.cfg.minBuyIn)}–{eth(row.t.cfg.maxBuyIn)}
                  </span>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
        {tables.data && tables.data.length === 0 && (
          <div className="panel" style={{ padding: 40, textAlign: "center" }}>
            <div className="h3">No tables yet</div>
            <p className="muted">Create the first one.</p>
          </div>
        )}
      </section>
      <CreateTable open={creating} onClose={() => setCreating(false)} />
      <style>{`.table-card:hover { transform: translateY(-3px); }`}</style>
    </main>
  );
}

function NotDeployed() {
  return (
    <div className="panel glow-border" style={{ padding: 28, marginBottom: 24 }}>
      <div className="h3">Contracts not deployed on {chain.name} yet</div>
      <p className="muted" style={{ lineHeight: 1.7 }}>
        From the project folder: copy <span className="kbd">.env.example</span> to <span className="kbd">.env</span>, set your deployer
        key, fund it at <a className="grad-text" href={FAUCET} target="_blank" rel="noreferrer">{FAUCET.replace("https://", "")}</a>, then
        run <span className="kbd">npm run deploy</span>. The app picks up the address automatically.
      </p>
    </div>
  );
}

function Hero() {
  const people = [
    { name: "Nova", cards: [48, 35], x: -230, r: -8 },
    { name: "You", cards: [-1, -1], x: 0, r: 0 },
    { name: "Orion", cards: [12, 25], x: 230, r: 8 },
  ];
  return (
    <section className="container" style={{ paddingTop: 72, paddingBottom: 40, display: "grid", gap: 56, justifyItems: "center", textAlign: "center" }}>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }} style={{ display: "grid", gap: 22, justifyItems: "center" }}>
        <span className="tag violet">Zero-knowledge mental poker · {chain.name}</span>
        <h1 className="h1">
          Everyone sees your cards.<br />
          <span className="grad-text">Except you.</span>
        </h1>
        <p className="lead" style={{ maxWidth: 640, margin: 0 }}>
          No-limit Texas Hold'em with your hole cards on your forehead. The deck is shuffled by every
          player under zero-knowledge proofs, so no server, dealer or contract ever knows a card.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
          <ConnectButton big />
          <Link to="/how" className="btn btn-lg">How it works →</Link>
        </div>
      </motion.div>

      <div style={{ position: "relative", height: 260, width: "min(720px, 100%)" }}>
        <div style={{ position: "absolute", inset: "50% 0 auto", height: 140, transform: "translateY(-10%)", borderRadius: "50%", background: "radial-gradient(ellipse at center, rgba(139,92,246,.25), transparent 70%)", filter: "blur(10px)" }} />
        {people.map((p, i) => (
          <motion.div
            key={p.name}
            style={{ position: "absolute", left: "50%", top: 0, display: "grid", justifyItems: "center", gap: 14 }}
            initial={{ opacity: 0, x: p.x - 50, y: 30 }}
            animate={{ opacity: 1, x: p.x - 50, y: [0, -10, 0] }}
            transition={{ opacity: { delay: 0.2 + i * 0.15 }, y: { duration: 4 + i, repeat: Infinity, ease: "easeInOut" } }}
          >
            <div style={{ display: "flex", gap: 6, transform: `rotate(${p.r}deg)` }}>
              <PlayingCard card={p.cards[0]} mine={p.cards[0] < 0} width={58} delay={0.4 + i * 0.1} />
              <PlayingCard card={p.cards[1]} mine={p.cards[1] < 0} width={58} delay={0.5 + i * 0.1} />
            </div>
            <div style={{ width: 70, height: 70, borderRadius: "50%", background: p.cards[0] < 0 ? "radial-gradient(circle at 35% 30%, #c4ff6b, #4c7a00)" : "radial-gradient(circle at 35% 30%, #a78bfa, #3b1d8f)", boxShadow: p.cards[0] < 0 ? "0 0 40px -6px rgba(184,255,60,.6)" : "0 0 30px -8px rgba(139,92,246,.6)" }} />
            <span className="mono" style={{ fontSize: 13, color: p.cards[0] < 0 ? "var(--lime)" : "var(--muted)" }}>{p.name}</span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function CreateTable({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const client = usePublicClient({ chainId: chain.id });
  const { isConnected } = useAccount();
  const { writeContractAsync, isPending } = useWriteContract();
  const [name, setName] = useState("Night Table");
  const [sb, setSb] = useState("0.0001");
  const [bb, setBb] = useState("0.0002");
  const [minB, setMinB] = useState("0.004");
  const [maxB, setMaxB] = useState("0.04");
  const [maxP, setMaxP] = useState(6);

  const submit = async () => {
    try {
      const hash = await writeContractAsync({
        address: POKER_ADDRESS!, abi: indianPokerAbi, functionName: "createTable", chainId: chain.id,
        args: [name, {
          smallBlind: parseEther(sb), bigBlind: parseEther(bb), minBuyIn: parseEther(minB), maxBuyIn: parseEther(maxB),
          maxPlayers: maxP, actionTimeout: 45, cryptoTimeout: 150,
        }],
      });
      const rc = await client!.waitForTransactionReceipt({ hash });
      const ev = parseEventLogs({ abi: indianPokerAbi, logs: rc.logs, eventName: "TableCreated" })[0] as any;
      onClose();
      toast("Table created");
      if (ev) nav(`/table/${ev.args.tableId}`);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="eyebrow">New table</div>
      <h3 className="h3" style={{ margin: "8px 0 20px" }}>Set the stakes</h3>
      <div style={{ display: "grid", gap: 14 }}>
        <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div className="field"><label>Small blind (ETH)</label><input className="input" value={sb} onChange={(e) => setSb(e.target.value)} /></div>
          <div className="field"><label>Big blind (ETH)</label><input className="input" value={bb} onChange={(e) => setBb(e.target.value)} /></div>
          <div className="field"><label>Min buy-in</label><input className="input" value={minB} onChange={(e) => setMinB(e.target.value)} /></div>
          <div className="field"><label>Max buy-in</label><input className="input" value={maxB} onChange={(e) => setMaxB(e.target.value)} /></div>
        </div>
        <div className="field">
          <label>Seats: {maxP}</label>
          <div style={{ display: "flex", gap: 8 }}>
            {[2, 3, 4, 5, 6].map((n) => (
              <button key={n} className={`btn btn-sm ${n === maxP ? "btn-primary" : ""}`} style={{ flex: 1 }} onClick={() => setMaxP(n)}>{n}</button>
            ))}
          </div>
        </div>
        {isConnected ? (
          <button className="btn btn-primary btn-lg" onClick={submit} disabled={isPending}>
            {isPending ? <span className="spinner" /> : null} Create table
          </button>
        ) : (
          <ConnectButton big />
        )}
      </div>
    </Modal>
  );
}
