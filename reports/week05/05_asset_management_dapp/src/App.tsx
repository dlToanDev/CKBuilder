import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ccc } from "@ckb-ccc/core";

import { createDevnetClient, defaultRpcUrl, identifyNetwork, type NetworkInfo } from "./services/client";
import { loadAccount, type AccountSummary } from "./services/assets";
import { DevWalletSigner, listDevAccounts, type DevAccount } from "./services/devwallet";
import { parseRecipient, shortHex } from "./services/format";
import { AppContext, type AppState } from "./state/context";
import { message, useTxFlow } from "./state/txFlow";
import { Badge, ConfirmDialog, ErrorBoundary, TxStatus } from "./components/common";
import { Overview } from "./components/Overview";
import { Tokens } from "./components/Tokens";
import { SporeDao } from "./components/SporeDao";
import { Cells } from "./components/Cells";

const TABS = ["Overview", "Tokens", "Spore & DAO", "Cells"] as const;
type Tab = (typeof TABS)[number];

function tabFromHash(): Tab {
  const h = decodeURIComponent(window.location.hash.slice(1)).toLowerCase();
  return TABS.find(t => t.toLowerCase().replace(/[^a-z]/g, "") === h.replace(/[^a-z]/g, "")) ?? "Overview";
}

export function App() {
  const rpcUrl = useMemo(() => defaultRpcUrl(), []);
  const [client, setClient] = useState<ccc.Client>();
  const [network, setNetwork] = useState<NetworkInfo>();
  const [networkError, setNetworkError] = useState<string>();
  const [devAccounts, setDevAccounts] = useState<DevAccount[]>([]);
  const [walletError, setWalletError] = useState<string>();
  const [signer, setSigner] = useState<DevWalletSigner>();
  const [watch, setWatch] = useState<{ lock: ccc.Script; address: string }>();
  const [watchInput, setWatchInput] = useState("");
  const [result, setResult] = useState<{ key: string; summary?: AccountSummary; error?: string }>();
  const [refreshKey, setRefreshKey] = useState(0);
  const [lock, setLock] = useState<ccc.Script>();
  const [tab, setTab] = useState<Tab>(tabFromHash);

  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);
  const tx = useTxFlow(rpcUrl, network?.genesisHash, refresh);

  // Network identity + client
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const net = await identifyNetwork(rpcUrl);
        if (cancelled) return;
        setNetwork(net);
        if (!net.ok) return setNetworkError(net.reason);
        setNetworkError(undefined);
        const c = await createDevnetClient(rpcUrl);
        if (!cancelled) setClient(prev => prev ?? c);
      } catch (error) {
        if (!cancelled) setNetworkError(message(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rpcUrl, refreshKey]);

  // Signer / watch target -> lock script
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (signer) {
        const s = (await signer.getRecommendedAddressObj()).script;
        if (!cancelled) setLock(s);
      } else setLock(watch?.lock);
    })();
    return () => {
      cancelled = true;
    };
  }, [signer, watch]);

  // Account data: results are keyed by (lock, refresh) so loading state is derived
  const loadKey = client && lock ? `${lock.hash()}:${refreshKey}` : undefined;
  useEffect(() => {
    if (!client || !lock || !loadKey) return;
    let cancelled = false;
    loadAccount(client, lock)
      .then(s => !cancelled && setResult({ key: loadKey, summary: s }))
      .catch(e => !cancelled && setResult({ key: loadKey, error: message(e) }));
    return () => {
      cancelled = true;
    };
  }, [client, lock, loadKey]);
  const current = result && result.key === loadKey ? result : undefined;
  const summary = current?.summary;
  const loadError = current?.error;
  const loading = !!loadKey && !current;

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Deep link ?account=N (dev convenience for documented screenshots): connects through the
  // same dev-wallet allow-list as the button; unknown accounts are ignored.
  const deepLinked = useRef(false);
  useEffect(() => {
    const wanted = Number(new URLSearchParams(window.location.search).get("account"));
    if (deepLinked.current || !wanted || !client || !network?.ok) return;
    deepLinked.current = true;
    listDevAccounts()
      .then(list => {
        const a = list.find(x => x.account === wanted);
        if (a) setSigner(new DevWalletSigner(client, a));
      })
      .catch(e => setWalletError(message(e)));
  }, [client, network]);

  const openWallet = async () => {
    setWalletError(undefined);
    try {
      setDevAccounts(await listDevAccounts());
    } catch (error) {
      setWalletError(message(error));
    }
  };

  const connect = (a: DevAccount) => {
    if (!client || !network?.ok) return setWalletError("Connect blocked: Devnet not verified");
    setWatch(undefined);
    setSigner(new DevWalletSigner(client, a));
    setDevAccounts([]);
  };

  const disconnect = () => {
    setSigner(undefined);
    setWatch(undefined);
    tx.cancel();
  };

  const startWatch = async () => {
    if (!client) return;
    try {
      const addr = await parseRecipient(client, watchInput);
      setSigner(undefined);
      setWatch({ lock: addr.script, address: addr.toString() });
      setWalletError(undefined);
    } catch (error) {
      setWalletError(message(error));
    }
  };

  const address = signer ? signer.account.address : watch?.address;
  const mode: AppState["mode"] = signer ? "wallet" : watch ? "watch" : "disconnected";
  const ctx: AppState = { rpcUrl, client, network, networkError, mode, lock, address, signer, summary, loading, loadError, refresh, refreshKey, tx };

  return (
    <AppContext.Provider value={ctx}>
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>◆</span>
          <div>
            <h1>CKBuilder Asset Manager</h1>
            <span className="muted small">CKB · sUDT/xUDT · Spore · Nervos DAO</span>
          </div>
        </div>
        <div className="netbox" aria-label="Network status">
          {network?.ok ? (
            <Badge tone="ok">{network.chain} · block {network.tip.toString()} · epoch {network.epoch}</Badge>
          ) : (
            <Badge tone="bad">{networkError ?? "Checking network…"}</Badge>
          )}
          <button className="icon" onClick={refresh} aria-label="Refresh data" title="Refresh">⟳</button>
        </div>
      </header>

      <section className="wallet card" aria-label="Wallet">
        {mode === "disconnected" ? (
          <div className="wallet-row">
            <button className="primary" onClick={openWallet} disabled={!network?.ok}>Connect dev wallet</button>
            <span className="muted">or watch any address (read-only):</span>
            <input aria-label="Address to watch" placeholder="ckt1…" value={watchInput} onChange={e => setWatchInput(e.target.value)} />
            <button onClick={startWatch} disabled={!client || !watchInput}>Watch</button>
          </div>
        ) : (
          <div className="wallet-row">
            <Badge tone={mode === "wallet" ? "ok" : "info"}>{mode === "wallet" ? `Dev wallet #${signer!.account.account}` : "Watch-only"}</Badge>
            {signer && <span className="muted">{signer.account.label}</span>}
            <code className="addr" title={address}>{shortHex(address ?? "", 18, 10)}</code>
            <button onClick={() => navigator.clipboard?.writeText(address ?? "")}>Copy</button>
            <button onClick={disconnect}>Disconnect</button>
          </div>
        )}
        {devAccounts.length > 0 && (
          <ul className="accounts" aria-label="Dev wallet accounts">
            {devAccounts.map(a => (
              <li key={a.account}>
                <button onClick={() => connect(a)}>
                  <strong>#{a.account}</strong> {a.label} <code>{shortHex(a.address, 14, 8)}</code>
                </button>
              </li>
            ))}
          </ul>
        )}
        {walletError && <div className="note error" role="alert">{walletError}</div>}
      </section>

      <nav className="tabs" role="tablist" aria-label="Sections">
        {TABS.map(t => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""}
            onClick={() => { window.location.hash = t.toLowerCase().replace(/[^a-z]/g, ""); setTab(t); }}>
            {t}
          </button>
        ))}
      </nav>

      <TxStatus state={tx.state} />

      <main>
        {!network?.ok ? (
          <div className="card error" role="alert">
            <strong>Devnet not available.</strong> {networkError} Start it with <code>offckb node</code>. The app refuses non-Devnet networks.
          </div>
        ) : (
          <ErrorBoundary label={tab} key={tab}>
            {tab === "Overview" && <Overview />}
            {tab === "Tokens" && <Tokens />}
            {tab === "Spore & DAO" && <SporeDao />}
            {tab === "Cells" && <Cells />}
          </ErrorBoundary>
        )}
      </main>

      <ConfirmDialog state={tx.state} onCancel={tx.cancel} onConfirm={() => signer && tx.confirm(signer)} />
      <footer className="muted small">Local OffCKB Devnet only · keys stay in the local dev wallet · no data leaves this machine</footer>
    </AppContext.Provider>
  );
}
