// Client engine shared by the web app and the bot runner.
// Syncs table/hand state, performs this player's cryptographic duties automatically
// (shuffle, deal, reveals, fold-dumps, timeout claims) and decrypts every card this
// player is allowed to see.
import type { Address, PublicClient, WalletClient, Hex } from "viem";
import { indianPokerAbi } from "./abi.ts";
import { ZERO, type KeyPair, type Point } from "./curve.ts";
import { initialDeck, flattenDeck, unflattenDeck, type Cipher } from "./cards.ts";
import {
  makeShuffleWitness, viewersFor, padViewers, shareTag, openShare, tryDecrypt, dealtCount,
  type ShuffleWitness,
} from "./protocol.ts";
import type { ProofResult } from "./prover.ts";

export const Phase = {
  None: 0, Shuffle: 1, Deal: 2, Preflop: 3, FlopReveal: 4, Flop: 5, TurnReveal: 6, Turn: 7,
  RiverReveal: 8, River: 9, Showdown: 10, Complete: 11,
} as const;
export const PHASE_NAMES = [
  "Waiting", "Shuffling", "Dealing", "Preflop", "Revealing flop", "Flop", "Revealing turn", "Turn",
  "Revealing river", "River", "Showdown", "Hand complete",
];
export const Act = { Fold: 0, CheckCall: 1, Raise: 2 } as const;

export interface ProverLike {
  shuffle(pk: Point, deck: Cipher[], w: ShuffleWitness): Promise<ProofResult>;
  reveal(key: KeyPair, c: Cipher): Promise<ProofResult>;
  share(key: KeyPair, c: Cipher, viewerPks: Point[], tag: bigint): Promise<ProofResult>;
}

export interface SeatView {
  owner: Address;
  session: Address;
  pkx: bigint;
  pky: bigint;
  stack: bigint;
  occupied: boolean;
  leaving: boolean;
  timeouts: number;
}

export interface TableConfig {
  smallBlind: bigint;
  bigBlind: bigint;
  minBuyIn: bigint;
  maxBuyIn: bigint;
  maxPlayers: number;
  actionTimeout: number;
  cryptoTimeout: number;
}

export interface TableView {
  name: string;
  creator: Address;
  cfg: TableConfig;
  button: number;
  handId: bigint;
  handsPlayed: bigint;
}

export interface HandView {
  tableId: bigint;
  phase: number;
  n: number;
  buttonIdx: number;
  shuffleStep: number;
  toAct: number;
  dealtMask: number;
  foldedMask: number;
  allInMask: number;
  needsAction: number;
  lockedMask: number;
  deadline: bigint;
  startBlock: bigint;
  currentBet: bigint;
  minRaise: bigint;
  pkx: bigint;
  pky: bigint;
  seatOf: readonly number[];
  streetBet: readonly bigint[];
  contributed: readonly bigint[];
  shareMask: readonly number[];
  card: readonly number[];
}

export interface EngineState {
  table: TableView;
  seats: SeatView[];
  handId: bigint;
  hand: HandView | null;
  mySeat: number; // -1 if not seated
  me: number; // participant index in the current hand, -1 if not in it
  /** Card per deck position as seen by this player: card index, or -1 unknown. */
  view: number[];
  duty: string | null; // what the engine is currently doing
  lastError: string | null;
  now: number;
}

const bit = (m: number, i: number) => (m & (1 << i)) !== 0;

/** Positions a participant must reveal right now (mirrors IndianPoker._required + fold dumps). */
export function revealDuties(h: HandView, me: number): number[] {
  const n = h.n;
  const b = 2 * n;
  const out: number[] = [];
  const folded = bit(h.foldedMask, me);
  for (let pos = 0; pos < b + 5; pos++) {
    if (bit(h.shareMask[pos], me)) continue;
    const own = pos < b && Math.floor(pos / 2) === me;
    if (own) continue; // published at deal
    let need = false;
    if (folded) need = true;
    else if (h.phase === Phase.FlopReveal) need = pos >= b && pos < b + 3;
    else if (h.phase === Phase.TurnReveal) need = pos === b + 3;
    else if (h.phase === Phase.RiverReveal) need = pos === b + 4;
    else if (h.phase === Phase.Showdown) need = pos >= b || !bit(h.foldedMask, Math.floor(pos / 2));
    if (need) out.push(pos);
  }
  // folded players only dump once there is something to do (never during shuffle/deal)
  if (folded && h.phase < Phase.Preflop) return [];
  return out;
}

export interface EngineOptions {
  client: PublicClient;
  wallet: WalletClient; // must have an account (session key or owner)
  address: Address;
  tableId: bigint;
  owner: Address; // the seat owner this engine plays for
  key: KeyPair | null;
  prover: ProverLike | null;
  autoDuties?: boolean;
  autoStart?: boolean;
  log?: (msg: string) => void;
  onState?: (s: EngineState) => void;
}

export class TableEngine {
  o: EngineOptions;
  state: EngineState | null = null;
  private busy = false;
  private stopped = false;
  private sendQueue: Promise<unknown> = Promise.resolve();
  private privateShares = new Map<string, Point>(); // `${handId}:${pos}:${sender}` -> d
  private deckCache = new Map<string, Cipher[]>(); // `${handId}:${step}`
  private viewCache = new Map<string, number>(); // `${handId}:${pos}` -> card
  private lastTimeoutClaim = 0;
  private completeSince = 0;

  constructor(o: EngineOptions) {
    this.o = { autoDuties: true, autoStart: true, ...o };
  }

  private log(m: string) {
    this.o.log?.(m);
  }

  stop() {
    this.stopped = true;
  }

  /** Poll loop. */
  async run(intervalMs = 700) {
    while (!this.stopped) {
      try {
        await this.tick();
      } catch (e: any) {
        this.log(`tick error: ${e?.shortMessage ?? e?.message ?? e}`);
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }

  async tick() {
    await this.sync();
    if (this.o.autoDuties && !this.busy) {
      this.busy = true;
      try {
        await this.doDuties();
      } catch (e: any) {
        const msg = e?.shortMessage ?? e?.message ?? String(e);
        if (this.state) this.state.lastError = msg;
        this.log(`duty error: ${msg}`);
      } finally {
        this.busy = false;
        if (this.state) {
          this.state.duty = null;
          this.emit();
        }
      }
    }
  }

  private emit() {
    if (this.state) this.o.onState?.({ ...this.state });
  }

  private setDuty(d: string | null) {
    if (this.state) {
      this.state.duty = d;
      this.emit();
    }
  }

  // ------------------------------------------------------------------ reads

  async sync(): Promise<EngineState> {
    const { client, address, tableId } = this.o;
    const [t, s] = (await client.readContract({
      address, abi: indianPokerAbi, functionName: "getTable", args: [tableId],
    })) as any;
    const table: TableView = {
      name: t.name, creator: t.creator, button: Number(t.button), handId: t.handId, handsPlayed: t.handsPlayed,
      cfg: {
        smallBlind: t.cfg.smallBlind, bigBlind: t.cfg.bigBlind, minBuyIn: t.cfg.minBuyIn, maxBuyIn: t.cfg.maxBuyIn,
        maxPlayers: Number(t.cfg.maxPlayers), actionTimeout: Number(t.cfg.actionTimeout), cryptoTimeout: Number(t.cfg.cryptoTimeout),
      },
    };
    const seats: SeatView[] = (s as any[]).map((x) => ({
      owner: x.owner, session: x.session, pkx: x.pkx, pky: x.pky, stack: x.stack,
      occupied: x.occupied, leaving: x.leaving, timeouts: Number(x.timeouts),
    }));
    let hand: HandView | null = null;
    if (table.handId > 0n) {
      const h = (await client.readContract({
        address, abi: indianPokerAbi, functionName: "getHand", args: [table.handId],
      })) as any;
      hand = {
        ...h,
        phase: Number(h.phase), n: Number(h.n), buttonIdx: Number(h.buttonIdx), shuffleStep: Number(h.shuffleStep),
        toAct: Number(h.toAct), dealtMask: Number(h.dealtMask), foldedMask: Number(h.foldedMask),
        allInMask: Number(h.allInMask), needsAction: Number(h.needsAction), lockedMask: Number(h.lockedMask),
        seatOf: h.seatOf.map(Number), shareMask: h.shareMask.map(Number), card: h.card.map(Number),
      };
    }
    const owner = this.o.owner.toLowerCase();
    const mySeat = seats.findIndex((x) => x.occupied && x.owner.toLowerCase() === owner);
    let me = -1;
    if (hand && mySeat >= 0) me = hand.seatOf.slice(0, hand.n).indexOf(mySeat);

    const view = hand ? await this.computeView(table.handId, hand, seats, me) : [];
    this.state = {
      table, seats, handId: table.handId, hand, mySeat, me, view,
      duty: this.state?.duty ?? null, lastError: this.state?.lastError ?? null,
      now: Math.floor(Date.now() / 1000),
    };
    this.emit();
    return this.state;
  }

  async ciphers(handId: bigint): Promise<{ c: Cipher[]; pub: Point[] }> {
    const r = (await this.o.client.readContract({
      address: this.o.address, abi: indianPokerAbi, functionName: "getCiphers", args: [handId],
    })) as any;
    const [c0x, c0y, c1x, c1y, dx, dy] = r as bigint[][];
    const c: Cipher[] = [];
    const pub: Point[] = [];
    for (let i = 0; i < 17; i++) {
      c.push({ c0: [c0x[i], c0y[i]], c1: [c1x[i], c1y[i]] });
      pub.push([dx[i], dy[i]]);
    }
    return { c, pub };
  }

  private async logs(eventName: "DeckShuffled" | "PrivateShares", handId: bigint, fromBlock: bigint) {
    const ev = indianPokerAbi.find((x: any) => x.type === "event" && x.name === eventName) as any;
    return (await this.o.client.getLogs({
      address: this.o.address, event: ev, args: { handId } as any, fromBlock, toBlock: "latest",
    })) as any[];
  }

  private async computeView(handId: bigint, h: HandView, seats: SeatView[], me: number): Promise<number[]> {
    const n = h.n;
    const dealt = dealtCount(n);
    const view = new Array<number>(dealt).fill(-1);
    for (let pos = 0; pos < dealt; pos++) if (h.card[pos] > 0) view[pos] = h.card[pos] - 1;
    if (me < 0 || !this.o.key || h.phase < Phase.Preflop) return view;

    // opponents' hole cards via private shares
    const need: number[] = [];
    for (let pos = 0; pos < 2 * n; pos++) {
      if (view[pos] >= 0 || Math.floor(pos / 2) === me) continue;
      const cached = this.viewCache.get(`${handId}:${pos}`);
      if (cached !== undefined) view[pos] = cached;
      else need.push(pos);
    }
    if (need.length === 0) return view;

    if (n > 2) {
      const logs = await this.logs("PrivateShares", handId, h.startBlock);
      for (const l of logs) {
        const sender = Number(l.args.sender);
        const pos = Number(l.args.pos);
        const owner = Math.floor(pos / 2);
        if (sender === me || owner === me) continue;
        const k = `${handId}:${pos}:${sender}`;
        if (this.privateShares.has(k)) continue;
        const slot = viewersFor(n, owner, sender).indexOf(me);
        if (slot < 0) continue;
        const env = l.args.envelopes as bigint[];
        const E: Point = [env[2 * slot], env[2 * slot + 1]];
        const sp = seats[h.seatOf[sender]];
        this.privateShares.set(k, openShare(this.o.key, [sp.pkx, sp.pky], E, shareTag(handId, pos)));
      }
    }
    const { c, pub } = await this.ciphers(handId);
    for (const pos of need) {
      const priv = new Map<number, Point>();
      for (let k = 0; k < n; k++) {
        const d = this.privateShares.get(`${handId}:${pos}:${k}`);
        if (d) priv.set(k, d);
      }
      const mask = h.shareMask[pos];
      const card = tryDecrypt(c[pos], n, mask === 0 ? ZERO : pub[pos], mask, priv, { index: me, key: this.o.key });
      if (card >= 0) {
        view[pos] = card;
        this.viewCache.set(`${handId}:${pos}`, card);
      }
    }
    return view;
  }

  // ------------------------------------------------------------------ writes

  /** Serialized writes so the session key never races its own nonce. */
  send(functionName: string, args: unknown[]): Promise<Hex> {
    const run = async () => {
      const { wallet, client, address } = this.o;
      // simulate first: surfaces the contract's error name and avoids paying for doomed txs
      try {
        await client.simulateContract({
          address, abi: indianPokerAbi, functionName: functionName as any, args: args as any,
          account: wallet.account!,
        } as any);
      } catch (e: any) {
        const name = e?.cause?.data?.errorName ?? e?.cause?.reason ?? e?.shortMessage ?? String(e);
        throw new Error(`${functionName}: ${name}`);
      }
      // Buffer the estimate: when several players submit at once, the LAST share/action also
      // decodes cards and advances the phase, costing more than it was estimated for.
      const est = await client.estimateContractGas({
        address, abi: indianPokerAbi, functionName: functionName as any, args: args as any,
        account: wallet.account!,
      } as any);
      const hash = await wallet.writeContract({
        address, abi: indianPokerAbi, functionName: functionName as any, args: args as any,
        account: wallet.account!, chain: wallet.chain, gas: (est * 3n) / 2n + 1_500_000n,
      } as any);
      const rc = await client.waitForTransactionReceipt({ hash, pollingInterval: 250 });
      if (rc.status !== "success") throw new Error(`${functionName} reverted`);
      return hash;
    };
    const p = this.sendQueue.then(run, run);
    this.sendQueue = p.catch(() => undefined);
    return p;
  }

  act(action: number, amount: bigint = 0n) {
    return this.send("act", [this.state!.handId, action, amount]);
  }

  startHand() {
    return this.send("startHand", [this.o.tableId]);
  }

  leave() {
    return this.send("leave", [this.o.tableId]);
  }

  // ------------------------------------------------------------------ duties

  private async doDuties() {
    const s = this.state;
    if (!s) return;
    const h = s.hand;
    const now = Math.floor(Date.now() / 1000);

    // auto-start the next hand (staggered by seat so players don't race)
    if (this.o.autoStart && s.mySeat >= 0 && (!h || h.phase === Phase.Complete || h.phase === Phase.None)) {
      const ready = s.seats.filter((x) => x.occupied && !x.leaving && x.stack > 0n).length;
      if (ready >= 2) {
        if (!this.completeSince) this.completeSince = Date.now();
        const wait = 3500 + s.mySeat * 1200;
        if (Date.now() - this.completeSince > wait) {
          this.completeSince = 0;
          this.setDuty("Starting next hand");
          await this.startHand().catch((e) => this.log(`startHand: ${e?.shortMessage ?? e}`));
        }
      } else this.completeSince = 0;
      return;
    }
    this.completeSince = 0;
    if (!h || s.me < 0 || !this.o.key || !this.o.prover) return;
    const me = s.me;
    const handId = s.handId;

    if (h.phase === Phase.Shuffle && h.shuffleStep === me) {
      this.setDuty(`Shuffling the deck (zk proof ${me + 1}/${h.n})`);
      let prev: Cipher[];
      if (me === 0) prev = initialDeck();
      else {
        const logs = await this.logs("DeckShuffled", handId, h.startBlock);
        const l = logs.find((x) => Number(x.args.step) === me - 1);
        if (!l) return;
        prev = unflattenDeck(l.args.deck as bigint[]);
      }
      const w = makeShuffleWitness();
      const r = await this.o.prover.shuffle([h.pkx, h.pky], prev, w);
      this.setDuty("Submitting shuffle");
      await this.send("submitShuffle", [handId, flattenDeck(prev), r.publicSignals.slice(0, 208), r.proof]);
      return;
    }

    if (h.phase === Phase.Deal && !bit(h.dealtMask, me)) {
      this.setDuty("Dealing: proving your public share");
      const { c } = await this.ciphers(handId);
      const ownD: bigint[][] = [];
      const ownP: bigint[][] = [];
      for (const pos of [2 * me, 2 * me + 1]) {
        const r = await this.o.prover.reveal(this.o.key, c[pos]);
        ownD.push(r.publicSignals.slice(0, 2));
        ownP.push(r.proof);
      }
      const subs: { pos: number; envelopes: bigint[]; proof: bigint[] }[] = [];
      if (h.n > 2) {
        let i = 0;
        for (let pos = 0; pos < 2 * h.n; pos++) {
          const owner = Math.floor(pos / 2);
          if (owner === me) continue;
          this.setDuty(`Dealing: private shares ${++i}/${2 * (h.n - 1)}`);
          const vpk = padViewers(viewersFor(h.n, owner, me).map((j) => {
            const st = s.seats[h.seatOf[j]];
            return [st.pkx, st.pky] as Point;
          }));
          const r = await this.o.prover.share(this.o.key, c[pos], vpk, shareTag(handId, pos));
          subs.push({ pos, envelopes: r.publicSignals.slice(0, 8), proof: r.proof });
        }
      }
      this.setDuty("Submitting deal");
      await this.send("submitDeal", [handId, ownD, ownP, subs]);
      return;
    }

    if (h.phase >= Phase.Preflop && h.phase <= Phase.Showdown) {
      const duties = revealDuties(h, me);
      if (duties.length > 0) {
        const { c } = await this.ciphers(handId);
        const d: bigint[][] = [];
        const p: bigint[][] = [];
        for (let i = 0; i < duties.length; i++) {
          this.setDuty(`Revealing shares ${i + 1}/${duties.length}`);
          const r = await this.o.prover.reveal(this.o.key, c[duties[i]]);
          d.push(r.publicSignals.slice(0, 2));
          p.push(r.proof);
        }
        this.setDuty("Submitting shares");
        await this.send("submitReveals", [handId, duties, d, p]);
        return;
      }
    }

    // enforce someone else's missed deadline (small grace period)
    if (h.phase !== Phase.Complete && now > Number(h.deadline) + 3 && Date.now() - this.lastTimeoutClaim > 8000) {
      this.lastTimeoutClaim = Date.now();
      this.setDuty("Claiming timeout");
      await this.send("claimTimeout", [handId]).catch((e) => this.log(`claimTimeout: ${e?.shortMessage ?? e}`));
    }
  }
}
