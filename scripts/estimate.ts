// Estimates deployment gas/cost on MegaETH testnet (no key needed): npm run estimate
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPublicClient, http, encodeDeployData } from "viem";
import { megaethTestnet } from "../sdk/src/chains.ts";
const c = createPublicClient({ chain: megaethTestnet, transport: http() });
const root = fileURLToPath(new URL("../contracts/out/", import.meta.url));
let total = 0n;
for (const [f, n, args] of [["ShuffleVerifier.sol","ShuffleVerifier",[]],["RevealVerifier.sol","RevealVerifier",[]],["ShareVerifier.sol","ShareVerifier",[]],["IndianPoker.sol","IndianPoker",["0x1111111111111111111111111111111111111111","0x2222222222222222222222222222222222222222","0x3333333333333333333333333333333333333333"]]] as const) {
  const j = JSON.parse(readFileSync(root + f + "/" + n + ".json", "utf8"));
  const data = encodeDeployData({ abi: j.abi, bytecode: j.bytecode.object, args: args as any });
  const g = await c.estimateGas({ account: "0x1111111111111111111111111111111111111111", data });
  total += g;
  console.log(n.padEnd(16), g.toString());
}
const gp = await c.getGasPrice();
console.log("total gas", total.toString(), "≈", Number(total * gp) / 1e18, "ETH at", Number(gp) / 1e9, "gwei");
