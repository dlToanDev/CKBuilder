import { useCallback, useRef, useState } from "react";
import { ccc } from "@ckb-ccc/core";
import { identifyNetwork, rawRpc } from "../services/client";
import { WalletRejectedError } from "../services/devwallet";

export type TxPhase = "idle" | "building" | "review" | "signing" | "submitted" | "committed" | "failed";
export type SummaryRow = [label: string, value: string];

export type TxState = {
  phase: TxPhase;
  label?: string;
  summary?: SummaryRow[];
  /** Melt and similar irreversible actions require typing this text */
  confirmText?: string;
  txHash?: string;
  error?: string;
  rejected?: boolean;
};

/** Pure transition guard (unit-tested): only one transaction may be in flight. */
export function canStart(phase: TxPhase) {
  return phase === "idle" || phase === "committed" || phase === "failed";
}

export function useTxFlow(rpcUrl: string, expectedGenesis: string | undefined, onDone: () => void) {
  const [state, setState] = useState<TxState>({ phase: "idle" });
  const pending = useRef<ccc.Transaction | undefined>(undefined);
  const busy = useRef(false);
  const sentHashes = useRef(new Set<string>());

  const prepare = useCallback(
    async (label: string, build: () => Promise<{ tx: ccc.Transaction; summary: SummaryRow[]; confirmText?: string }>) => {
      if (busy.current) return;
      busy.current = true;
      setState({ phase: "building", label });
      try {
        const { tx, summary, confirmText } = await build();
        pending.current = tx;
        setState({ phase: "review", label, summary, confirmText });
      } catch (error) {
        busy.current = false;
        setState({ phase: "failed", label, error: message(error) });
      }
    },
    []
  );

  const cancel = useCallback(() => {
    pending.current = undefined;
    busy.current = false;
    setState({ phase: "idle" });
  }, []);

  const confirm = useCallback(
    async (signer: ccc.Signer) => {
      const tx = pending.current;
      if (!tx || state.phase !== "review") return;
      setState(s => ({ ...s, phase: "signing" }));
      try {
        // Network mismatch prevention: re-identify right before signing
        const net = await identifyNetwork(rpcUrl);
        if (!net.ok || (expectedGenesis && net.genesisHash !== expectedGenesis)) {
          throw new Error(`Network mismatch: ${net.reason ?? "genesis changed"}. Nothing was signed.`);
        }
        const signed = await signer.signTransaction(tx);
        const hash = signed.hash();
        if (sentHashes.current.has(hash)) throw new Error("Duplicate transaction blocked");
        sentHashes.current.add(hash);
        const txHash = await signer.client.sendTransaction(signed);
        pending.current = undefined;
        setState(s => ({ ...s, phase: "submitted", txHash }));

        for (let i = 0; i < 90; i++) {
          const r = await rawRpc<{ tx_status: { status: string; reason?: string } }>(rpcUrl, "get_transaction", [txHash]);
          if (r.tx_status.status === "committed") {
            setState(s => ({ ...s, phase: "committed" }));
            onDone();
            return;
          }
          if (r.tx_status.status === "rejected") throw new Error(`Rejected: ${r.tx_status.reason ?? "unknown"}`);
          await new Promise(res => setTimeout(res, 2000));
        }
        throw new Error("Not committed after 3 minutes; check the transaction hash later");
      } catch (error) {
        setState(s => ({ ...s, phase: "failed", error: message(error), rejected: error instanceof WalletRejectedError }));
      } finally {
        busy.current = false;
      }
    },
    [rpcUrl, expectedGenesis, onDone, state.phase]
  );

  return { state, prepare, confirm, cancel };
}

export function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\s+/g, " ").slice(0, 300);
}
