import { useEffect, useMemo, useRef, useState } from "react";
import { createPublicClient, createWalletClient, http, parseEventLogs, type Address, type Hex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { TableEngine, indianPokerAbi, type EngineState } from "@sdk";
import { chain, POKER_ADDRESS, RPC_URL } from "../config";
import { getProver } from "../lib/workerProver";
import type { TableSecrets } from "../lib/session";

export const publicClient = createPublicClient({ chain, transport: http(RPC_URL, { batch: false }) });

export function useEngine(tableId: bigint, owner: Address | undefined, secrets: TableSecrets | null) {
  const [state, setState] = useState<EngineState | null>(null);
  const [proving, setProving] = useState<string | null>(null);
  const engineRef = useRef<TableEngine | null>(null);
  const seated = !!secrets;

  useEffect(() => {
    if (!POKER_ADDRESS) return;
    const prover = seated ? getProver() : null;
    if (prover) prover.onProgress = (c, busy) => setProving(busy ? c : null);
    const account = privateKeyToAccount((secrets?.sessionKey ?? generatePrivateKey()) as Hex);
    const wallet = createWalletClient({ chain, transport: http(RPC_URL), account });
    const engine = new TableEngine({
      client: publicClient as any,
      wallet: wallet as any,
      address: POKER_ADDRESS,
      tableId,
      owner: owner ?? "0x0000000000000000000000000000000000000000",
      key: secrets?.key ?? null,
      prover,
      autoDuties: seated,
      autoStart: seated,
      onState: setState,
      log: (m) => console.debug("[engine]", m),
    });
    engineRef.current = engine;
    engine.run(seated ? 600 : 1200);
    return () => engine.stop();
  }, [tableId, owner, secrets?.sessionKey, seated]);

  return { state, engine: engineRef.current, proving };
}

export interface FeedItem {
  key: string;
  block: bigint;
  kind: string;
  args: any;
}

/** Event feed for one hand (actions, reveals, payouts). */
export function useHandFeed(handId: bigint | undefined, startBlock: bigint | undefined) {
  const [items, setItems] = useState<FeedItem[]>([]);
  useEffect(() => {
    setItems([]);
    if (!POKER_ADDRESS || !handId || startBlock === undefined) return;
    let stop = false;
    const load = async () => {
      try {
        const logs = await publicClient.getLogs({ address: POKER_ADDRESS!, fromBlock: startBlock, toBlock: "latest" });
        const parsed = parseEventLogs({ abi: indianPokerAbi, logs }) as any[];
        const mine = parsed
          .filter((l) => l.args?.handId === handId && l.eventName !== "DeckShuffled")
          .map((l) => ({ key: `${l.transactionHash}:${l.logIndex}`, block: l.blockNumber, kind: l.eventName, args: l.args }));
        // DeckShuffled carries 208 words; keep it light
        const shuffles = parsed
          .filter((l) => l.eventName === "DeckShuffled" && l.args?.handId === handId)
          .map((l) => ({ key: `${l.transactionHash}:${l.logIndex}`, block: l.blockNumber, kind: "DeckShuffled", args: { step: l.args.step } }));
        if (!stop) setItems([...shuffles, ...mine].sort((a, b) => (a.block === b.block ? 0 : a.block < b.block ? -1 : 1)));
      } catch {
        /* transient RPC errors are fine */
      }
    };
    load();
    const id = setInterval(load, 2000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [handId, startBlock]);
  return items;
}

export function useNow() {
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 250);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function useSessionBalance(addr: Address | undefined) {
  const [bal, setBal] = useState<bigint | null>(null);
  useEffect(() => {
    if (!addr) return;
    let stop = false;
    const load = () => publicClient.getBalance({ address: addr }).then((b) => !stop && setBal(b)).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [addr]);
  return bal;
}

export const useMemoBig = useMemo;
