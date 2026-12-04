import { createConfig, http } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import type { Address } from "viem";
import { megaethTestnet, localAnvil, FAUCET_URL } from "@sdk";
import deployments from "./deployments.json";

const NETWORK = (import.meta.env.VITE_NETWORK as string) ?? "megaeth";
export const chain = NETWORK === "local" ? localAnvil : megaethTestnet;
export const RPC_URL = chain.rpcUrls.default.http[0];
export const FAUCET = FAUCET_URL;
export const EXPLORER = chain.blockExplorers?.default.url;

const dep = (deployments as Record<string, any>)[String(chain.id)];
export const POKER_ADDRESS: Address | undefined = dep?.address;
export const DEPLOYMENT = dep as
  | { address: Address; startBlock: number; deployer: Address; verifiers: Record<string, Address> }
  | undefined;

/** ETH forwarded to the session key at join, to pay for proofs/actions without wallet popups. */
export const SESSION_GAS = NETWORK === "local" ? 10n ** 17n : 3n * 10n ** 15n;

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors:
    NETWORK === "local"
      ? [injected(), mock({ accounts: ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8"], features: { reconnect: true } })]
      : [injected()],
  transports: { [chain.id]: http(RPC_URL) } as any,
  multiInjectedProviderDiscovery: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
