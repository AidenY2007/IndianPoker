// Tiny .env loader + network selection shared by the scripts.
import { readFileSync, existsSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { megaethTestnet, localAnvil } from "../sdk/src/chains.ts";

export const ROOT = new URL("../", import.meta.url);

export function loadEnv() {
  const f = new URL(".env", ROOT);
  if (!existsSync(f)) return;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export function arg(name: string, def?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

// Anvil's well-known first dev key (local only, never holds real value)
const ANVIL_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

export function network() {
  loadEnv();
  const name = arg("network", process.env.NETWORK ?? "megaeth");
  const chain = name === "local" ? localAnvil : megaethTestnet;
  const rpc = name === "local" ? localAnvil.rpcUrls.default.http[0] : process.env.RPC_URL ?? megaethTestnet.rpcUrls.default.http[0];
  let pk = (name === "local" ? ANVIL_KEY : process.env.PRIVATE_KEY) as Hex | undefined;
  if (!pk) {
    console.error("\n  Missing PRIVATE_KEY. Copy .env.example to .env and put your deployer EOA's key in it.\n");
    process.exit(1);
  }
  if (!pk.startsWith("0x")) pk = `0x${pk}` as Hex;
  const account = privateKeyToAccount(pk);
  const transport = http(rpc, { batch: false, retryCount: 3 });
  const client = createPublicClient({ chain, transport });
  const wallet = createWalletClient({ chain, transport, account });
  return { name, chain, rpc, account, client, wallet };
}
