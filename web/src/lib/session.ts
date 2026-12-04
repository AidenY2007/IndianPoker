// Per-table secrets, derived from ONE wallet signature:
//   - the BabyJubJub key that decrypts/shuffles cards
//   - a session (hot) EOA that sends game txs without wallet popups
// Deterministic, so signing again on any device recovers the same seat.
import { keccak256, concat, toBytes, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { keyFromSeed, keyFromSk, type KeyPair } from "@sdk";
import { chain } from "../config";

export interface TableSecrets {
  key: KeyPair;
  sessionKey: Hex;
  sessionAddress: Address;
}

export const sessionMessage = (owner: Address, contract: Address, tableId: bigint) =>
  `Indian Hold'em — unlock your seat\n\n` +
  `This signature derives your private card key and a session key for table #${tableId}.\n` +
  `It does not authorize any transfer.\n\n` +
  `Player: ${owner}\nContract: ${contract}\nChain: ${chain.id}`;

const storeKey = (owner: Address, contract: Address, tableId: bigint) =>
  `ip:secrets:${chain.id}:${contract.toLowerCase()}:${tableId}:${owner.toLowerCase()}`;

export async function deriveSecrets(signature: Hex): Promise<TableSecrets> {
  const key = await keyFromSeed(toBytes(signature));
  const sessionKey = keccak256(concat([signature, toHex("session")]));
  return { key, sessionKey, sessionAddress: privateKeyToAccount(sessionKey).address };
}

export function saveSecrets(owner: Address, contract: Address, tableId: bigint, s: TableSecrets) {
  try {
    localStorage.setItem(storeKey(owner, contract, tableId), JSON.stringify({ sk: s.key.sk.toString(), sessionKey: s.sessionKey }));
  } catch {
    /* storage unavailable: user re-signs next time */
  }
}

export function loadSecrets(owner: Address, contract: Address, tableId: bigint): TableSecrets | null {
  try {
    const raw = localStorage.getItem(storeKey(owner, contract, tableId));
    if (!raw) return null;
    const { sk, sessionKey } = JSON.parse(raw);
    return { key: keyFromSk(BigInt(sk)), sessionKey, sessionAddress: privateKeyToAccount(sessionKey).address };
  } catch {
    return null;
  }
}
