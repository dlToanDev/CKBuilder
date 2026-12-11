import { createContext, useContext } from "react";
import type { ccc } from "@ckb-ccc/core";
import type { NetworkInfo } from "../services/client";
import type { AccountSummary } from "../services/assets";
import type { DevWalletSigner } from "../services/devwallet";
import type { useTxFlow } from "./txFlow";

export type AppState = {
  rpcUrl: string;
  client?: ccc.Client;
  network?: NetworkInfo;
  networkError?: string;
  mode: "disconnected" | "wallet" | "watch";
  lock?: ccc.Script;
  address?: string;
  signer?: DevWalletSigner;
  summary?: AccountSummary;
  loading: boolean;
  loadError?: string;
  refresh: () => void;
  refreshKey: number;
  tx: ReturnType<typeof useTxFlow>;
};

export const AppContext = createContext<AppState | undefined>(undefined);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("AppContext missing");
  return ctx;
}
