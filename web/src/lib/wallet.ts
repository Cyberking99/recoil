"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  http,
  parseAbi,
  type Address,
  type Chain,
  type EIP1193Provider,
  type PublicClient,
} from "viem";
import { baseSepolia, unichainSepolia } from "viem/chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const CHAINS: Record<number, Chain> = { [unichainSepolia.id]: unichainSepolia, [baseSepolia.id]: baseSepolia };

export const FAUCETS: Record<number, string> = {
  [unichainSepolia.id]: "https://docs.unichain.org/docs/tools/faucets",
  [baseSepolia.id]: "https://docs.base.org/base-chain/tools/network-faucets",
};

// Minimal ABIs (the dashboard bundle stays independent of ../shared).
const INTENT_TUPLE =
  "(address user, address inputToken, uint256 inputAmount, uint256 originChainId, address originEscrow, uint256 destChainId, address destSettler, address outputToken, uint256 minOutput, address recipient, uint32 fillDeadline, uint256 nonce)";
export const escrowAbi = parseAbi([`function open(${INTENT_TUPLE} intent) returns (bytes32 intentHash)`]);
export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function mint(address to, uint256 amount)",
]);

const publicClients = new Map<number, PublicClient>();
/** Read-only client on the chain's public RPC (the wallet may be on another chain). */
export function publicClient(chainId: number): PublicClient {
  let c = publicClients.get(chainId);
  if (!c) {
    c = createPublicClient({ chain: CHAINS[chainId], transport: http(undefined, { retryCount: 3 }) }) as PublicClient;
    publicClients.set(chainId, c);
  }
  return c;
}

export function walletClient(account: Address, chainId: number) {
  return createWalletClient({ account, chain: CHAINS[chainId], transport: custom(window.ethereum!) });
}

/** Switches the wallet to `chainId`, adding the chain first if the wallet doesn't know it. */
export async function ensureChain(account: Address, chainId: number) {
  const wallet = walletClient(account, chainId);
  if ((await wallet.getChainId()) === chainId) return;
  try {
    await wallet.switchChain({ id: chainId });
  } catch (err) {
    const code = (err as { code?: number; cause?: { code?: number } }).code ?? (err as { cause?: { code?: number } }).cause?.code;
    if (code !== 4902) throw err;
    await wallet.addChain({ chain: CHAINS[chainId] });
    await wallet.switchChain({ id: chainId });
  }
}

/** Short, human error text from a wallet/viem error. */
export function walletError(err: unknown): string {
  const e = err as { shortMessage?: string; message?: string; code?: number; cause?: { code?: number } };
  if (e.code === 4001 || e.cause?.code === 4001 || /rejected|denied/i.test(e.shortMessage ?? e.message ?? "")) {
    return "Request rejected in your wallet.";
  }
  return (e.shortMessage ?? e.message ?? "Something went wrong").split("\n")[0];
}

/** The injected wallet (MetaMask, Rabby, Coinbase Wallet…): account, chain, connect. */
export function useWallet() {
  const [available, setAvailable] = useState(false);
  const [account, setAccount] = useState<Address>();
  const [chainId, setChainId] = useState<number>();

  useEffect(() => {
    const eth = window.ethereum;
    // Detection runs after mount: window.ethereum doesn't exist during the static prerender.
    const init = setTimeout(() => setAvailable(Boolean(eth)), 0);
    if (!eth) return () => clearTimeout(init);

    const onAccounts = (accts: string[]) => setAccount(accts[0] ? getAddress(accts[0]) : undefined);
    const onChain = (id: string) => setChainId(Number(id));
    // Already authorized? (no popup)
    eth.request({ method: "eth_accounts" }).then(onAccounts).catch(() => {});
    eth.request({ method: "eth_chainId" }).then(onChain).catch(() => {});
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      clearTimeout(init);
      eth.removeListener("accountsChanged", onAccounts);
      eth.removeListener("chainChanged", onChain);
    };
  }, []);

  const connect = useCallback(async () => {
    const eth = window.ethereum;
    if (!eth) throw new Error("No browser wallet found.");
    const accts = await eth.request({ method: "eth_requestAccounts" });
    setAccount(accts[0] ? getAddress(accts[0]) : undefined);
    setChainId(Number(await eth.request({ method: "eth_chainId" })));
  }, []);

  return { available, account, chainId, connect };
}
