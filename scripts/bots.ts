// Fills a table with bot players so you can play solo.
//   npm run bots -- --table 1 --count 2            (MegaETH; funds bots from PRIVATE_KEY)
//   npm run bots -- --table 1 --count 3 --network local
// Bots keep their keys in .bots.json (git-ignored). Ctrl-C makes them leave and cash out.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createWalletClient, http, formatEther, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { network, ROOT, arg } from "./env.ts";
import {
  indianPokerAbi, TableEngine, Prover, randomKey, keyFromSk, G, Phase, Act, type CircuitName,
} from "../sdk/src/index.ts";

const net = network();
const { client, chain, rpc } = net;
const deployments = JSON.parse(readFileSync(new URL("web/src/deployments.json", ROOT), "utf8"));
const dep = deployments[String(chain.id)];
if (!dep) throw new Error(`No deployment for chain ${chain.id}. Run npm run deploy first.`);
const address = dep.address as Hex;
const tableId = BigInt(arg("table", "1")!);
const count = Number(arg("count", "2"));
const style = arg("style", "calling"); // calling | aggressive

const circuitsDir = fileURLToPath(new URL("web/public/circuits/", ROOT));
const prover = new Prover((c: CircuitName) => ({ wasm: circuitsDir + c + ".wasm", zkey: circuitsDir + c + ".zkey" }));

const store = new URL(".bots.json", ROOT);
type BotKey = { pk: Hex; sk: string };
const keys: BotKey[] = existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : [];
while (keys.length < count) keys.push({ pk: generatePrivateKey(), sk: randomKey().sk.toString() });
writeFileSync(store, JSON.stringify(keys, null, 2));

const NAMES = ["Nova", "Vega", "Orion", "Lyra", "Atlas", "Echo"];

async function main() {
  const [t, seats] = (await client.readContract({ address, abi: indianPokerAbi, functionName: "getTable", args: [tableId] })) as any;
  if (t.cfg.bigBlind === 0n) throw new Error(`table ${tableId} does not exist`);
  const buyIn = t.cfg.minBuyIn * 3n > t.cfg.maxBuyIn ? t.cfg.maxBuyIn : t.cfg.minBuyIn * 3n;
  const gas = parseEther(net.name === "local" ? "1" : "0.003");
  console.log(`\n  ${t.name}: buy-in ${formatEther(buyIn)} ETH, ${count} bot(s)\n`);

  const engines: TableEngine[] = [];
  for (let i = 0; i < count; i++) {
    const acct = privateKeyToAccount(keys[i].pk);
    const wallet = createWalletClient({ chain, transport: http(rpc), account: acct });
    const key = keyFromSk(BigInt(keys[i].sk));
    const name = NAMES[i % NAMES.length];
    const say = (m: string) => console.log(`  [${name}] ${m}`);

    const seated = (seats as any[]).findIndex((s) => s.occupied && s.owner.toLowerCase() === acct.address.toLowerCase());
    if (seated < 0) {
      // fund the bot from the deployer key
      const need = buyIn + gas;
      const bal = await client.getBalance({ address: acct.address });
      if (bal < need) {
        const h = await net.wallet.sendTransaction({ to: acct.address, value: need - bal, account: net.account, chain });
        await client.waitForTransactionReceipt({ hash: h });
      }
      const pok = await prover.reveal(key, { c0: G, c1: G });
      let joined = -1;
      for (let attempt = 0; attempt < 4 && joined < 0; attempt++) {
        const fresh = (await client.readContract({ address, abi: indianPokerAbi, functionName: "getTable", args: [tableId] })) as any;
        const free = (fresh[1] as any[]).findIndex((s, idx) => idx < Number(t.cfg.maxPlayers) && !s.occupied);
        if (free < 0) break;
        try {
          const args = [tableId, free, buyIn, key.pk, pok.proof, "0x0000000000000000000000000000000000000000"] as const;
          await client.simulateContract({ address, abi: indianPokerAbi, functionName: "join", account: acct, args: args as any, value: buyIn } as any);
          const h = await wallet.writeContract({ address, abi: indianPokerAbi, functionName: "join", account: acct, chain, args: args as any, value: buyIn } as any);
          const rc = await client.waitForTransactionReceipt({ hash: h });
          if (rc.status === "success") joined = free;
        } catch (e: any) {
          say(`seat ${free} taken, retrying (${e?.shortMessage ?? e})`);
        }
      }
      if (joined < 0) { say("no free seat, skipping"); continue; }
      say(`joined seat ${joined}`);
    } else say(`already in seat ${seated}`);

    let lastDuty = "";
    let acting = false;
    const engine = new TableEngine({
      client: client as any, wallet: wallet as any, address, tableId, owner: acct.address, key, prover,
      log: (m) => say(m),
      onState: (s) => {
        if (s.duty && s.duty !== lastDuty) say(s.duty);
        lastDuty = s.duty ?? "";
        const h = s.hand;
        if (!h || acting || s.me < 0) return;
        const betting = [Phase.Preflop, Phase.Flop, Phase.Turn, Phase.River].includes(h.phase as any);
        if (!betting || h.toAct !== s.me) return;
        acting = true;
        const toCall = h.currentBet - h.streetBet[s.me];
        const stack = s.seats[s.mySeat].stack;
        let action: number = Act.CheckCall, amount = 0n;
        const r = Math.random();
        if (style === "aggressive" && r < 0.25 && stack > toCall + h.minRaise && (h.lockedMask & (1 << s.me)) === 0) {
          action = Act.Raise;
          amount = h.currentBet + h.minRaise;
        } else if (toCall > stack / 3n && r < 0.5) action = Act.Fold;
        setTimeout(() => {
          engine.act(action, amount)
            .then(() => say(action === Act.Fold ? "folds" : action === Act.Raise ? `raises to ${formatEther(amount)}` : toCall > 0n ? "calls" : "checks"))
            .catch((e) => say(`act failed: ${e?.shortMessage ?? e}`))
            .finally(() => (acting = false));
        }, 900 + Math.random() * 1200);
      },
    });
    engines.push(engine);
    engine.run(800);
  }

  process.on("SIGINT", async () => {
    console.log("\n  bots leaving table…");
    for (const e of engines) {
      e.stop();
      await e.leave().catch(() => undefined);
    }
    await (globalThis as any).curve_bn128?.terminate?.();
    process.exit(0);
  });
}

main().catch((e) => {
  console.error(e?.shortMessage ?? e);
  process.exit(1);
});
