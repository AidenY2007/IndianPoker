// Deploys the verifiers + IndianPoker from your EOA and writes web/src/deployments.json.
//   npm run deploy                 # MegaETH testnet (PRIVATE_KEY from .env)
//   npm run deploy -- --network local
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { formatEther, parseEther, type Hex } from "viem";
import { network, ROOT, arg } from "./env.ts";
import { indianPokerAbi } from "../sdk/src/abi.ts";
import { FAUCET_URL } from "../sdk/src/chains.ts";

const { name, chain, client, wallet, account } = network();

function artifact(file: string, contract: string) {
  const j = JSON.parse(readFileSync(new URL(`contracts/out/${file}/${contract}.json`, ROOT), "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object as Hex };
}

async function deploy(label: string, file: string, contract: string, args: unknown[] = []) {
  const { abi, bytecode } = artifact(file, contract);
  process.stdout.write(`  deploying ${label.padEnd(16)} `);
  const hash = await wallet.deployContract({ abi, bytecode, args, account, chain } as any);
  const rc = await client.waitForTransactionReceipt({ hash });
  if (rc.status !== "success" || !rc.contractAddress) throw new Error(`${label} deployment failed (${hash})`);
  console.log(`${rc.contractAddress}  (gas ${rc.gasUsed})`);
  return { address: rc.contractAddress, block: rc.blockNumber };
}

async function main() {
  const bal = await client.getBalance({ address: account.address });
  console.log(`\n  Network   ${chain.name} (${chain.id})`);
  console.log(`  Deployer  ${account.address}`);
  console.log(`  Balance   ${formatEther(bal)} ETH\n`);
  if (bal < parseEther("0.005")) {
    console.error(`  Not enough ETH to deploy (need ~0.005). Get testnet ETH at ${FAUCET_URL}\n`);
    process.exit(1);
  }

  const shuffle = await deploy("ShuffleVerifier", "ShuffleVerifier.sol", "ShuffleVerifier");
  const reveal = await deploy("RevealVerifier", "RevealVerifier.sol", "RevealVerifier");
  const share = await deploy("ShareVerifier", "ShareVerifier.sol", "ShareVerifier");
  const poker = await deploy("IndianPoker", "IndianPoker.sol", "IndianPoker", [shuffle.address, reveal.address, share.address]);

  // default tables
  const tables = [
    { name: "Neon Lounge", sb: "0.0001", bb: "0.0002", min: "0.004", max: "0.04", maxPlayers: 6 },
    { name: "Heads-Up Duel", sb: "0.0005", bb: "0.001", min: "0.02", max: "0.1", maxPlayers: 2 },
    { name: "Midnight Six", sb: "0.001", bb: "0.002", min: "0.04", max: "0.4", maxPlayers: 6 },
  ];
  if (arg("tables", "yes") !== "no") {
    for (const t of tables) {
      const hash = await wallet.writeContract({
        address: poker.address, abi: indianPokerAbi, functionName: "createTable", account, chain,
        args: [t.name, {
          smallBlind: parseEther(t.sb), bigBlind: parseEther(t.bb), minBuyIn: parseEther(t.min), maxBuyIn: parseEther(t.max),
          maxPlayers: t.maxPlayers, actionTimeout: 45, cryptoTimeout: 150,
        }],
      });
      await client.waitForTransactionReceipt({ hash });
      console.log(`  table     ${t.name}`);
    }
  }

  mkdirSync(new URL("web/src/", ROOT), { recursive: true });
  const file = new URL("web/src/deployments.json", ROOT);
  const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  all[String(chain.id)] = {
    network: name,
    address: poker.address,
    verifiers: { shuffle: shuffle.address, reveal: reveal.address, share: share.address },
    startBlock: Number(poker.block),
    deployer: account.address,
    deployedAt: new Date().toISOString(),
  };
  writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
  console.log(`\n  ✓ IndianPoker at ${poker.address}`);
  console.log(`  ✓ wrote web/src/deployments.json`);
  if (chain.blockExplorers) console.log(`  ↗ ${chain.blockExplorers.default.url}/address/${poker.address}\n`);
}

main().catch((e) => {
  console.error(e?.shortMessage ?? e);
  process.exit(1);
});
