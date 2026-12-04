import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useAccount, useSignMessage, useWriteContract, useSendTransaction, useSwitchChain } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import {
  indianPokerAbi, Phase, PHASE_NAMES, Act, G, evaluate7, categoryOf, type EngineState, type HandView,
} from "@sdk";
import { POKER_ADDRESS, chain, SESSION_GAS, FAUCET } from "../config";
import { useEngine, useHandFeed, useNow, useSessionBalance, publicClient, type FeedItem } from "../hooks/useEngine";
import { deriveSecrets, loadSecrets, saveSecrets, sessionMessage, type TableSecrets } from "../lib/session";
import { getProver } from "../lib/workerProver";
import { PlayingCard } from "../components/PlayingCard";
import { ConnectButton } from "../components/Nav";
import { Modal, eth, shortAddr, useToast, errMsg, Avatar } from "../components/ui";

const BETTING: number[] = [Phase.Preflop, Phase.Flop, Phase.Turn, Phase.River];
const bit = (m: number, i: number) => (m & (1 << i)) !== 0;

export function TablePage() {
  const { id } = useParams();
  const tableId = BigInt(id ?? "1");
  const { address } = useAccount();
  const [secrets, setSecrets] = useState<TableSecrets | null>(null);

  useEffect(() => {
    setSecrets(address && POKER_ADDRESS ? loadSecrets(address, POKER_ADDRESS, tableId) : null);
  }, [address, tableId]);

  const { state, engine, proving } = useEngine(tableId, address, secrets);
  const feed = useHandFeed(state?.handId || undefined, state?.hand?.startBlock);
  const [joinSeat, setJoinSeat] = useState<number | null>(null);

  if (!POKER_ADDRESS) {
    return <div className="container" style={{ padding: 60 }}><div className="h3">Contracts not deployed on {chain.name}.</div><Link to="/" className="grad-text">← back</Link></div>;
  }
  if (!state) {
    return <div className="container" style={{ padding: 60, display: "flex", gap: 12, alignItems: "center" }}><span className="spinner" /> Loading table…</div>;
  }
  if (state.table.cfg.bigBlind === 0n) {
    return <div className="container" style={{ padding: 60 }}><div className="h3">Table #{String(tableId)} doesn't exist.</div><Link to="/" className="grad-text">← all tables</Link></div>;
  }

  const seatedNoKey = state.mySeat >= 0 && !secrets;

  return (
    <main className="table-page">
      <div className="table-grid">
        <section className="table-stage">
          <TableHeader state={state} />
          <Felt state={state} feed={feed} onSit={(s) => setJoinSeat(s)} canSit={state.mySeat < 0} />
          <ActionBar state={state} engine={engine} />
        </section>
        <aside className="side">
          <DutyPanel state={state} proving={proving} hasKey={!!secrets} />
          {seatedNoKey && <UnlockPanel tableId={tableId} onUnlocked={setSecrets} />}
          {secrets && state.mySeat >= 0 && <SessionPanel state={state} secrets={secrets} engine={engine} />}
          <Feed state={state} feed={feed} />
        </aside>
      </div>
      <JoinModal
        seat={joinSeat}
        state={state}
        tableId={tableId}
        onClose={() => setJoinSeat(null)}
        onJoined={(s) => {
          setSecrets(s);
          setJoinSeat(null);
        }}
      />
      <style>{tableCss}</style>
    </main>
  );
}

// ---------------------------------------------------------------- header

function TableHeader({ state }: { state: EngineState }) {
  const { table } = state;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div>
        <Link to="/" className="muted" style={{ fontSize: 13 }}>← Tables</Link>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 4 }}>
          <h1 className="h3" style={{ fontSize: 26 }}>{table.name}</h1>
          <span className="mono" style={{ color: "var(--violet-2)" }}>{eth(table.cfg.smallBlind)}/{eth(table.cfg.bigBlind)} ETH</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <span className="tag">Hand #{String(table.handsPlayed)}</span>
        <span className="tag cyan">No-limit</span>
        <span className="tag violet">{table.cfg.maxPlayers}-max</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- felt

function seatPos(k: number, total: number) {
  const a = Math.PI / 2 + (k * 2 * Math.PI) / total;
  return { left: `${50 + 44 * Math.cos(a)}%`, top: `${50 + 41 * Math.sin(a)}%` };
}

function betPos(k: number, total: number) {
  const a = Math.PI / 2 + (k * 2 * Math.PI) / total;
  return { left: `${50 + 26 * Math.cos(a)}%`, top: `${50 + 22 * Math.sin(a)}%` };
}

function payoutsOf(feed: FeedItem[]) {
  const m = new Map<number, { amount: bigint; score: number }>();
  for (const f of feed) if (f.kind === "Payout") m.set(Number(f.args.participant), { amount: f.args.amount, score: Number(f.args.score) });
  return m;
}

function Felt({ state, feed, onSit, canSit }: { state: EngineState; feed: FeedItem[]; onSit: (s: number) => void; canSit: boolean }) {
  const { table, seats, hand } = state;
  const max = table.cfg.maxPlayers;
  const anchor = state.mySeat >= 0 ? state.mySeat : 0;
  const live = hand && hand.phase !== Phase.Complete && hand.phase !== Phase.None;
  const n = hand?.n ?? 0;
  const pot = hand ? hand.contributed.slice(0, n).reduce((a, b) => a + b, 0n) : 0n;
  const payouts = hand?.phase === Phase.Complete ? payoutsOf(feed) : new Map();
  const board = hand ? [0, 1, 2, 3, 4].map((i) => state.view[2 * n + i] ?? -1) : [];
  const shown = hand ? (hand.phase >= Phase.Flop ? (hand.phase >= Phase.Turn ? (hand.phase >= Phase.River ? 5 : 4) : 3) : 0) : 0;

  return (
    <div className="felt-wrap">
      <div className="felt">
        <div className="felt-ring" />
        <div className="felt-center">
          <PhaseRail hand={hand} />
          <div className="board">
            {[0, 1, 2, 3, 4].map((i) => {
              const c = board[i];
              const visible = hand && (c >= 0 || i < shown);
              return visible ? <PlayingCard key={`${state.handId}-b${i}-${c}`} card={c} width={58} delay={i * 0.08} encrypted={c < 0} /> : <PlayingCard key={i} empty width={58} />;
            })}
          </div>
          <div className="pot">
            <span className="muted" style={{ fontSize: 12, letterSpacing: ".12em" }}>POT</span>
            <motion.span key={String(pot)} initial={{ scale: 1.2, color: "#f9c74f" }} animate={{ scale: 1, color: "#ffffff" }} className="mono" style={{ fontSize: 22, fontWeight: 600 }}>
              {eth(pot, 5)}
            </motion.span>
          </div>
        </div>

        {Array.from({ length: max }).map((_, s) => {
          const k = (s - anchor + max) % max;
          const seat = seats[s];
          const p = hand ? hand.seatOf.slice(0, n).indexOf(s) : -1;
          return (
            <div key={s} className="seat" style={seatPos(k, max)}>
              {seat.occupied ? (
                <SeatView state={state} seat={s} p={p} live={!!live} payout={p >= 0 ? payouts.get(p) : undefined} board={board} />
              ) : canSit ? (
                <button className="empty-seat" onClick={() => onSit(s)}>
                  <span style={{ fontSize: 20 }}>+</span>
                  <span>Sit</span>
                </button>
              ) : (
                <div className="empty-seat dim">Empty</div>
              )}
            </div>
          );
        })}
        {hand && hand.phase !== Phase.Complete && Array.from({ length: max }).map((_, s) => {
          const k = (s - anchor + max) % max;
          const p = hand.seatOf.slice(0, n).indexOf(s);
          if (p < 0 || hand.streetBet[p] === 0n) return null;
          return (
            <motion.div key={`bet-${s}`} className="bet-chip" style={{ ...betPos(k, max), position: "absolute" }} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}>
              <span className="chip-dot" /> {eth(hand.streetBet[p], 5)}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

function PhaseRail({ hand }: { hand: HandView | null }) {
  const steps = [
    { label: "Shuffle", at: [Phase.Shuffle] },
    { label: "Deal", at: [Phase.Deal] },
    { label: "Pre", at: [Phase.Preflop] },
    { label: "Flop", at: [Phase.FlopReveal, Phase.Flop] },
    { label: "Turn", at: [Phase.TurnReveal, Phase.Turn] },
    { label: "River", at: [Phase.RiverReveal, Phase.River] },
    { label: "Show", at: [Phase.Showdown, Phase.Complete] },
  ];
  const ph = hand?.phase ?? 0;
  const cur = steps.findIndex((s) => (s.at as number[]).includes(ph));
  return (
    <div className="rail">
      {steps.map((s, i) => (
        <div key={s.label} className={`rail-step ${i < cur ? "done" : ""} ${i === cur ? "now" : ""}`}>
          <div className="rail-bar">{i === cur && <motion.div layoutId="railglow" className="rail-glow" />}</div>
          <span>{s.label}</span>
        </div>
      ))}
    </div>
  );
}

function SeatView({ state, seat, p, live, payout, board }: { state: EngineState; seat: number; p: number; live: boolean; payout?: { amount: bigint; score: number }; board: number[] }) {
  const now = useNow();
  const s = state.seats[seat];
  const h = state.hand;
  const isMe = seat === state.mySeat;
  const inHand = h && p >= 0;
  const folded = inHand && bit(h!.foldedMask, p);
  const allIn = inHand && bit(h!.allInMask, p);
  const acting = inHand && live && BETTING.includes(h!.phase) && h!.toAct === p && bit(h!.needsAction, p);
  const isButton = inHand && h!.buttonIdx === p;
  const cards = inHand ? [state.view[2 * p] ?? -1, state.view[2 * p + 1] ?? -1] : [];
  const known = cards.filter((c) => c >= 0);
  const boardKnown = board.filter((c) => c >= 0);
  const strength = known.length === 2 ? categoryOf(evaluate7([...known, ...boardKnown])) : null;
  const left = acting ? Math.max(0, Number(h!.deadline) - now) : 0;
  const total = state.table.cfg.actionTimeout;

  return (
    <div className={`seat-card ${isMe ? "me" : ""} ${folded ? "folded" : ""} ${acting ? "acting" : ""} ${payout ? "winner" : ""}`}>
      {inHand && (
        <div className="seat-cards">
          {cards.map((c, i) => (
            <PlayingCard key={`${state.handId}-${p}-${i}-${c}`} card={c} mine={isMe && c < 0} width={isMe ? 62 : 52} delay={i * 0.1} encrypted={!isMe && c < 0 && h!.phase < Phase.Preflop} />
          ))}
        </div>
      )}
      <div className="seat-body">
        <div style={{ position: "relative" }}>
          <Avatar addr={s.owner} size={42} />
          {acting && (
            <svg className="timer" viewBox="0 0 48 48">
              <circle cx="24" cy="24" r="22" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - left / total} />
            </svg>
          )}
          {isButton && <span className="dealer">D</span>}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="seat-name">{isMe ? "You" : shortAddr(s.owner)}</div>
          <div className="mono seat-stack">{eth(s.stack, 5)}</div>
        </div>
      </div>
      <div className="seat-tags">
        {folded && <span className="tag">Folded</span>}
        {allIn && <span className="tag pink">All-in</span>}
        {s.leaving && <span className="tag">Leaving</span>}
        {acting && <span className="tag lime">{Math.ceil(left)}s</span>}
        {payout && <span className="tag lime">+{eth(payout.amount, 5)}</span>}
        {!isMe && strength && !folded && <span className="tag violet">{strength}</span>}
        {isMe && inHand && known.length < 2 && !folded && <span className="tag lime">Hidden from you</span>}
        {isMe && strength && <span className="tag violet">{strength}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- action bar

function ActionBar({ state, engine }: { state: EngineState; engine: any }) {
  const toast = useToast();
  const h = state.hand;
  const me = state.me;
  const [busy, setBusy] = useState(false);
  const myTurn = !!h && me >= 0 && BETTING.includes(h.phase) && h.toAct === me && bit(h.needsAction, me);
  const stack = state.mySeat >= 0 ? state.seats[state.mySeat].stack : 0n;
  const myBet = h && me >= 0 ? h.streetBet[me] : 0n;
  const toCall = h && me >= 0 ? (h.currentBet > myBet ? h.currentBet - myBet : 0n) : 0n;
  const maxTo = myBet + stack;
  const minTo = h ? (h.currentBet + h.minRaise > maxTo ? maxTo : h.currentBet + h.minRaise) : 0n;
  const locked = h && me >= 0 ? bit(h.lockedMask, me) : false;
  const canRaise = !!h && maxTo > (h?.currentBet ?? 0n) && !locked;
  const pot = h ? h.contributed.slice(0, h.n).reduce((a, b) => a + b, 0n) : 0n;
  const [raiseTo, setRaiseTo] = useState(0n);

  useEffect(() => setRaiseTo(minTo), [String(minTo), state.handId, h?.phase]);

  const go = async (a: number, amt = 0n) => {
    setBusy(true);
    try {
      await engine.act(a, amt);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!h || me < 0) {
    return (
      <div className="action-bar placeholder">
        <span className="muted">{state.mySeat >= 0 ? "You're in from the next hand." : "Watching. Pick an empty seat to play."}</span>
      </div>
    );
  }
  if (!myTurn) {
    const waitingOn = h && BETTING.includes(h.phase) ? state.seats[h.seatOf[h.toAct]] : null;
    return (
      <div className="action-bar placeholder">
        <span className="muted">
          {h.phase === Phase.Complete ? "Next hand starts automatically…" : waitingOn ? `Waiting for ${waitingOn.owner.toLowerCase() === state.seats[state.mySeat]?.owner.toLowerCase() ? "you" : shortAddr(waitingOn.owner)}` : PHASE_NAMES[h.phase] + "…"}
        </span>
      </div>
    );
  }
  const presets: [string, bigint][] = [
    ["Min", minTo],
    ["½ Pot", h.currentBet + pot / 2n],
    ["Pot", h.currentBet + pot],
    ["All-in", maxTo],
  ];
  return (
    <motion.div className="action-bar" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
      <button className="btn btn-lg" style={{ borderColor: "rgba(255,61,129,.4)", color: "var(--pink)" }} disabled={busy} onClick={() => go(Act.Fold)}>Fold</button>
      <button className="btn btn-lg" disabled={busy} onClick={() => go(Act.CheckCall)}>
        {toCall === 0n ? "Check" : `Call ${eth(toCall > stack ? stack : toCall, 5)}`}
      </button>
      {canRaise && (
        <div className="raise">
          <div style={{ display: "flex", gap: 6 }}>
            {presets.map(([l, v]) => (
              <button key={l} className="btn btn-sm" onClick={() => setRaiseTo(v < minTo ? minTo : v > maxTo ? maxTo : v)}>{l}</button>
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={1000}
            value={maxTo > minTo ? Number(((raiseTo - minTo) * 1000n) / (maxTo - minTo)) : 1000}
            onChange={(e) => setRaiseTo(minTo + ((maxTo - minTo) * BigInt(e.target.value)) / 1000n)}
          />
        </div>
      )}
      {canRaise && (
        <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => go(Act.Raise, raiseTo)}>
          {raiseTo >= maxTo ? "All-in" : h.currentBet === 0n ? "Bet" : "Raise to"} {eth(raiseTo, 5)}
        </button>
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------- side panels

function DutyPanel({ state, proving, hasKey }: { state: EngineState; proving: string | null; hasKey: boolean }) {
  const h = state.hand;
  const now = useNow();
  let status = "Waiting for players";
  let detail = "A hand starts automatically once two players are seated.";
  if (h && h.phase !== Phase.Complete) {
    status = PHASE_NAMES[h.phase];
    const nm = (p: number) => (p === state.me ? "you" : shortAddr(state.seats[h.seatOf[p]].owner));
    if (h.phase === Phase.Shuffle) detail = `${nm(h.shuffleStep)} ${h.shuffleStep === state.me ? "are" : "is"} shuffling & re-encrypting the deck (step ${h.shuffleStep + 1}/${h.n}).`;
    else if (h.phase === Phase.Deal) {
      const waiting = Array.from({ length: h.n }, (_, i) => i).filter((i) => !bit(h.dealtMask, i));
      detail = `Exchanging decryption shares. Waiting on ${waiting.map(nm).join(", ")}.`;
    } else if (BETTING.includes(h.phase)) detail = `Betting round. ${h.toAct === state.me ? "Your move." : `${nm(h.toAct)} to act.`}`;
    else detail = "Players are publishing decryption shares for the next cards.";
  } else if (h?.phase === Phase.Complete) {
    status = "Hand complete";
    detail = "Next hand starts in a few seconds.";
  }
  const left = h && h.phase !== Phase.Complete ? Math.max(0, Number(h.deadline) - now) : 0;
  return (
    <div className="panel glow-border" style={{ padding: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="eyebrow">Status</span>
        {h && h.phase !== Phase.Complete && <span className="mono muted" style={{ fontSize: 12 }}>{Math.ceil(left)}s</span>}
      </div>
      <div className="h3" style={{ marginTop: 8, fontSize: 19 }}>{status}</div>
      <p className="muted" style={{ fontSize: 13, lineHeight: 1.55, margin: "6px 0 0" }}>{detail}</p>
      {hasKey && (state.duty || proving) && (
        <div className="duty">
          <span className="spinner" />
          <span>{state.duty ?? `Generating ${proving} proof`}</span>
        </div>
      )}
      {state.lastError && hasKey && <div style={{ marginTop: 10, fontSize: 12, color: "var(--pink)" }} className="mono">{state.lastError.slice(0, 140)}</div>}
    </div>
  );
}

function UnlockPanel({ tableId, onUnlocked }: { tableId: bigint; onUnlocked: (s: TableSecrets) => void }) {
  const { address } = useAccount();
  const { signMessageAsync, isPending } = useSignMessage();
  const toast = useToast();
  const unlock = async () => {
    try {
      const sig = await signMessageAsync({ message: sessionMessage(address!, POKER_ADDRESS!, tableId) });
      const s = await deriveSecrets(sig);
      saveSecrets(address!, POKER_ADDRESS!, tableId, s);
      onUnlocked(s);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <div className="panel" style={{ padding: 18, borderColor: "rgba(184,255,60,.35)" }}>
      <div className="h3" style={{ fontSize: 17 }}>You're seated here</div>
      <p className="muted" style={{ fontSize: 13 }}>Sign once to recover your card key on this device. Without it you can't shuffle or reveal, and you'd time out.</p>
      <button className="btn btn-primary" onClick={unlock} disabled={isPending}>Unlock seat</button>
    </div>
  );
}

function SessionPanel({ state, secrets, engine }: { state: EngineState; secrets: TableSecrets; engine: any }) {
  const bal = useSessionBalance(secrets.sessionAddress);
  const { sendTransactionAsync, isPending } = useSendTransaction();
  const toast = useToast();
  const low = bal !== null && bal < SESSION_GAS / 4n;
  const seat = state.seats[state.mySeat];
  return (
    <div className="panel" style={{ padding: 18, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="eyebrow">Your seat</span>
        {seat.leaving && <span className="tag">Leaving after hand</span>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div><div className="muted" style={{ fontSize: 12 }}>Stack</div><div className="mono" style={{ fontSize: 17 }}>{eth(seat.stack, 5)}</div></div>
        <div>
          <div className="muted" style={{ fontSize: 12 }}>Session gas</div>
          <div className="mono" style={{ fontSize: 17, color: low ? "var(--pink)" : undefined }}>{bal === null ? "…" : eth(bal, 5)}</div>
        </div>
      </div>
      <div className="mono muted" style={{ fontSize: 11 }}>session {shortAddr(secrets.sessionAddress)} · acts for you, no popups</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          className="btn btn-sm"
          disabled={isPending}
          onClick={() =>
            sendTransactionAsync({ to: secrets.sessionAddress, value: SESSION_GAS, chainId: chain.id })
              .then(() => toast("Session topped up"))
              .catch((e) => toast(errMsg(e), "error"))
          }
        >
          Top up gas
        </button>
        <button
          className="btn btn-sm"
          style={{ marginLeft: "auto" }}
          disabled={seat.leaving}
          onClick={() => engine?.leave().then(() => toast("You'll cash out after this hand")).catch((e: any) => toast(errMsg(e), "error"))}
        >
          Leave table
        </button>
      </div>
    </div>
  );
}

function feedLine(f: FeedItem, state: EngineState): { text: string; color?: string } | null {
  const h = state.hand;
  const nm = (p: number) => {
    if (!h) return `P${p}`;
    const seat = h.seatOf[p];
    return seat === state.mySeat ? "You" : shortAddr(state.seats[seat]?.owner) || `Seat ${seat + 1}`;
  };
  const a = f.args;
  switch (f.kind) {
    case "HandStarted": return { text: `Hand started · ${a.n} players`, color: "var(--cyan)" };
    case "DeckShuffled": return { text: `${nm(Number(a.step))} shuffled + re-encrypted the deck ✓ zk proof` };
    case "PrivateShares": return null;
    case "ShareRevealed": return null;
    case "PlayerAction": {
      const verb = Number(a.action) === 0 ? "folds" : Number(a.action) === 1 ? (a.amount > 0n ? `calls ${eth(a.amount, 5)}` : "checks") : `raises to ${eth(a.total, 5)}`;
      return { text: `${nm(Number(a.participant))} ${verb}`, color: Number(a.action) === 2 ? "var(--violet-2)" : undefined };
    }
    case "CardRevealed": {
      const pos = Number(a.pos);
      const n = h?.n ?? 0;
      return { text: pos >= 2 * n ? `Board card decrypted on-chain` : `${nm(Math.floor(pos / 2))}'s card opened at showdown` };
    }
    case "Payout": return { text: `${nm(Number(a.participant))} wins ${eth(a.amount, 5)}${a.score > 0n ? ` · ${categoryOf(Number(a.score))}` : ""}`, color: "var(--lime)" };
    case "HandAborted": return { text: `Hand aborted · staller slashed`, color: "var(--pink)" };
    case "PhaseChanged": return Number(a.phase) === Phase.Deal ? { text: "Deck locked · dealing private shares", color: "var(--cyan)" } : null;
    default: return null;
  }
}

function Feed({ state, feed }: { state: EngineState; feed: FeedItem[] }) {
  const lines = feed.map((f) => ({ f, l: feedLine(f, state) })).filter((x) => x.l);
  const shares = feed.filter((f) => f.kind === "PrivateShares").length;
  const reveals = feed.filter((f) => f.kind === "ShareRevealed").length;
  return (
    <div className="panel" style={{ padding: 18, display: "grid", gap: 10, minHeight: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
        <span className="eyebrow" style={{ whiteSpace: "nowrap" }}>On-chain log</span>
        <span className="mono muted" style={{ fontSize: 11 }}>{shares} private · {reveals} public shares</span>
      </div>
      <div className="scroll-y" style={{ maxHeight: 320, display: "grid", gap: 6, alignContent: "start" }}>
        <AnimatePresence initial={false}>
          {lines.slice().reverse().map(({ f, l }) => (
            <motion.div key={f.key} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} style={{ fontSize: 13, color: l!.color ?? "var(--muted)", lineHeight: 1.4 }}>
              {l!.text}
            </motion.div>
          ))}
        </AnimatePresence>
        {lines.length === 0 && <div className="muted" style={{ fontSize: 13 }}>Nothing yet.</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- join

function JoinModal({ seat, state, tableId, onClose, onJoined }: { seat: number | null; state: EngineState; tableId: bigint; onClose: () => void; onJoined: (s: TableSecrets) => void }) {
  const { address, isConnected, chainId } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync } = useWriteContract();
  const { switchChainAsync } = useSwitchChain();
  const toast = useToast();
  const cfg = state.table.cfg;
  const [buyIn, setBuyIn] = useState("");
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (seat !== null) {
      setBuyIn(formatEther(cfg.minBuyIn * 5n > cfg.maxBuyIn ? cfg.maxBuyIn : cfg.minBuyIn * 5n));
      setStep(0);
    }
  }, [seat]);

  const join = async () => {
    try {
      if (chainId !== chain.id) await switchChainAsync({ chainId: chain.id });
      const amount = parseEther(buyIn || "0");
      if (amount < cfg.minBuyIn || amount > cfg.maxBuyIn) throw new Error(`Buy-in must be ${eth(cfg.minBuyIn)}–${eth(cfg.maxBuyIn)} ETH`);
      setStep(1);
      const sig = await signMessageAsync({ message: sessionMessage(address!, POKER_ADDRESS!, tableId) });
      const secrets = await deriveSecrets(sig);
      setStep(2);
      const pok = await getProver().reveal(secrets.key, { c0: G, c1: G });
      setStep(3);
      const hash = await writeContractAsync({
        address: POKER_ADDRESS!, abi: indianPokerAbi, functionName: "join", chainId: chain.id,
        args: [tableId, seat!, amount, secrets.key.pk, pok.proof as any, secrets.sessionAddress],
        value: amount + SESSION_GAS,
      });
      setStep(4);
      const rc = await publicClient.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("join reverted");
      saveSecrets(address!, POKER_ADDRESS!, tableId, secrets);
      toast("Seated. Your hand starts as soon as another player joins.");
      onJoined(secrets);
    } catch (e) {
      setStep(0);
      toast(errMsg(e), "error");
    }
  };

  const steps = ["Sign to derive your card key", "Prove key ownership (zk)", "Confirm buy-in", "Waiting for confirmation"];
  const amt = (() => { try { return parseEther(buyIn || "0"); } catch { return 0n; } })();

  return (
    <Modal open={seat !== null} onClose={step === 0 ? onClose : () => {}}>
      <div className="eyebrow">Seat {seat !== null ? seat + 1 : ""}</div>
      <h3 className="h3" style={{ margin: "8px 0 4px" }}>Take a seat</h3>
      <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>{state.table.name} · blinds {eth(cfg.smallBlind)}/{eth(cfg.bigBlind)} ETH</p>
      {!isConnected ? (
        <ConnectButton big />
      ) : (
        <div style={{ display: "grid", gap: 16, marginTop: 14 }}>
          <div className="field">
            <label>Buy-in (ETH) · {eth(cfg.minBuyIn)} – {eth(cfg.maxBuyIn)}</label>
            <input className="input" value={buyIn} onChange={(e) => setBuyIn(e.target.value)} disabled={step > 0} />
          </div>
          <div className="mono muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
            + {eth(SESSION_GAS, 4)} ETH to your session key for proof/action gas<br />
            total {eth(amt + SESSION_GAS, 5)} ETH · <a href={FAUCET} target="_blank" rel="noreferrer" className="grad-text">faucet ↗</a>
          </div>
          {step > 0 && (
            <div style={{ display: "grid", gap: 8 }}>
              {steps.map((s, i) => (
                <div key={s} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: i + 1 < step ? "var(--lime)" : i + 1 === step ? "var(--text)" : "var(--dim)" }}>
                  {i + 1 < step ? "✓" : i + 1 === step ? <span className="spinner" /> : "○"} {s}
                </div>
              ))}
            </div>
          )}
          <button className="btn btn-primary btn-lg" onClick={join} disabled={step > 0}>
            {step > 0 ? "Joining…" : "Sit down"}
          </button>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- styles

const tableCss = `
.table-page { padding: 20px 0 40px; }
.table-grid { width: min(1440px, 100% - 32px); margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 20px; }
.table-stage { display: grid; gap: 16px; align-content: start; }
.side { display: grid; gap: 14px; align-content: start; }
.felt-wrap { position: relative; width: 100%; height: clamp(470px, calc(100vh - 290px), 700px); }
.felt { position: absolute; inset: 70px 70px 90px; border-radius: 50%;
  background: radial-gradient(ellipse at 50% 40%, #12121d 0%, #08080e 60%, #050508 100%);
  box-shadow: inset 0 0 120px rgba(0,0,0,.9), 0 40px 120px -40px rgba(139,92,246,.35); }
.felt-ring { position: absolute; inset: -2px; border-radius: 50%; padding: 2px;
  background: conic-gradient(from var(--a, 0deg), rgba(139,92,246,.9), rgba(34,211,238,.8), rgba(255,61,129,.6), rgba(139,92,246,.9));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
  animation: ring 8s linear infinite; filter: drop-shadow(0 0 12px rgba(139,92,246,.6)); }
@property --a { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
@keyframes ring { to { --a: 360deg; } }
.felt-center { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 16px; }
.board { display: flex; gap: 8px; min-height: 82px; }
.pot { display: grid; justify-items: center; gap: 2px; }
.rail { display: flex; gap: 6px; }
.rail-step { display: grid; gap: 5px; justify-items: center; font-size: 10px; font-family: var(--mono); color: var(--dim); letter-spacing: .06em; text-transform: uppercase; }
.rail-bar { width: 38px; height: 3px; border-radius: 3px; background: rgba(255,255,255,.08); position: relative; overflow: visible; }
.rail-step.done .rail-bar { background: rgba(139,92,246,.6); }
.rail-step.done { color: var(--muted); }
.rail-step.now { color: var(--text); }
.rail-glow { position: absolute; inset: -1px; border-radius: 3px; background: var(--grad); box-shadow: 0 0 12px var(--cyan); }
.seat { position: absolute; transform: translate(-50%, -50%); z-index: 2; }
.seat-card { display: grid; justify-items: center; gap: 6px; transition: opacity .3s; }
.seat-card.folded { opacity: .38; }
.seat-cards { display: flex; gap: 5px; margin-bottom: -16px; z-index: 1; }
.seat-body { display: flex; align-items: center; gap: 10px; padding: 8px 14px 8px 8px; border-radius: 999px; background: rgba(10,10,16,.92); border: 1px solid var(--line-2); min-width: 150px; position: relative; z-index: 2; }
.seat-card.me .seat-body { border-color: rgba(184,255,60,.5); box-shadow: 0 0 30px -10px rgba(184,255,60,.6); }
.seat-card.acting .seat-body { border-color: var(--cyan); box-shadow: 0 0 34px -6px rgba(34,211,238,.7); }
.seat-card.winner .seat-body { border-color: var(--gold); box-shadow: 0 0 40px -6px rgba(249,199,79,.7); }
.seat-name { font-weight: 600; font-size: 13px; white-space: nowrap; }
.seat-stack { font-size: 12px; color: var(--muted); }
.seat-tags { display: flex; gap: 4px; flex-wrap: wrap; justify-content: center; max-width: 220px; min-height: 22px; }
.timer { position: absolute; inset: -4px; width: 50px; height: 50px; transform: rotate(-90deg); }
.timer circle { fill: none; stroke: var(--cyan); stroke-width: 3; stroke-linecap: round; transition: stroke-dashoffset .25s linear; filter: drop-shadow(0 0 4px var(--cyan)); }
.dealer { position: absolute; right: -6px; bottom: -4px; width: 20px; height: 20px; border-radius: 50%; background: #fff; color: #000; font-size: 11px; font-weight: 800; display: grid; place-items: center; box-shadow: 0 2px 8px rgba(0,0,0,.6); }
.bet-chip { z-index: 3; transform: translate(-50%, -50%); display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: rgba(0,0,0,.7); border: 1px solid rgba(249,199,79,.4); font-family: var(--mono); font-size: 12px; color: var(--gold); white-space: nowrap; }
.chip-dot { width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(circle, #fff3c4 0 30%, var(--gold) 32%); box-shadow: 0 0 8px var(--gold); }
.empty-seat { width: 96px; height: 96px; border-radius: 50%; border: 1.5px dashed rgba(255,255,255,.18); background: rgba(0,0,0,.5); color: var(--muted); display: grid; place-content: center; justify-items: center; gap: 2px; cursor: pointer; font-size: 13px; transition: all .2s; }
.empty-seat:hover:not(.dim) { border-color: var(--cyan); color: var(--cyan); box-shadow: 0 0 30px -8px rgba(34,211,238,.7); }
.empty-seat.dim { cursor: default; opacity: .5; width: 76px; height: 76px; }
.action-bar { display: flex; gap: 10px; align-items: center; padding: 14px; border-radius: 18px; background: rgba(12,12,19,.9); border: 1px solid var(--line-2); flex-wrap: wrap; min-height: 80px; }
.action-bar.placeholder { justify-content: center; font-size: 14px; }
.raise { display: grid; gap: 8px; flex: 1; min-width: 220px; }
.duty { display: flex; gap: 10px; align-items: center; margin-top: 12px; padding: 10px 12px; border-radius: 12px; background: rgba(34,211,238,.07); border: 1px solid rgba(34,211,238,.25); font-size: 13px; color: var(--cyan); }
@media (max-width: 1100px) { .table-grid { grid-template-columns: 1fr; } }
@media (max-width: 720px) {
  .felt-wrap { aspect-ratio: auto; height: 640px; min-height: 0; }
  .felt { inset: 80px 24px 100px; border-radius: 160px; }
  .seat-body { min-width: 0; padding-right: 10px; }
  .board .pcard { --w: 44px !important; }
}
`;
