import { useEffect, useState } from "react";
import { useApp } from "../state/context";
import { formatCkb, parseRecipient, parseUnits, shortHex } from "../services/format";
import { buildMeltSpore, buildMintSpore, buildTransferSpore, listSpores, toSafeContent, type SporeItem } from "../services/spore";
import { buildClaim, buildDeposit, buildWithdrawPrepare, listDaoPositions, type DaoPosition } from "../services/dao";
import { canStart, message } from "../state/txFlow";
import { Badge, Empty, ErrorNote, Loading } from "./common";

export function SporeDao() {
  const { mode } = useApp();
  if (mode === "disconnected") return <Empty>Connect the dev wallet or watch an address.</Empty>;
  return (
    <div className="grid">
      <SporePanel />
      <DaoPanel />
    </div>
  );
}

function useLoader<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    let cancelled = false;
    load()
      .then(data => !cancelled && setResult({ key, data }))
      .catch(e => !cancelled && setResult({ key, error: message(e) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = result?.key === key ? result : undefined;
  return { data: current?.data, error: current?.error };
}

function SporeContent({ spore }: { spore: SporeItem }) {
  const safe = toSafeContent(spore.contentType, spore.contentBytes);
  if (safe.kind === "text") return <pre className="content">{safe.text}{safe.truncated ? "\n…" : ""}</pre>;
  if (safe.kind === "image") return <img className="content-img" src={safe.dataUrl} alt={`Spore ${shortHex(spore.id)} image`} />;
  return <p className="muted small">{safe.size} bytes · {safe.reason}</p>;
}

function SporePanel() {
  const { client, lock, signer, mode, tx, refreshKey } = useApp();
  const { data: spores, error } = useLoader(() => (client && lock ? listSpores(client, lock) : new Promise<never>(() => {})), `${lock?.hash()}:${refreshKey}`);
  const [contentType, setContentType] = useState("text/plain");
  const [content, setContent] = useState("");
  const [to, setTo] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const ready = mode === "wallet" && canStart(tx.state.phase);

  const mint = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    if (!signer) return;
    await tx.prepare("Mint Spore", async () => {
      const { tx: t, id } = await buildMintSpore(signer, contentType, content);
      const out = t.outputs.find(o => o.type?.args === id)!;
      return {
        tx: t,
        summary: [["Spore ID", id], ["Content type", contentType], ["Content bytes", String(new TextEncoder().encode(content).length)], ["Spore capacity (locked)", formatCkb(out.capacity)], ["Cluster", "none (public Spore)"]],
      };
    });
  };

  const transfer = async (s: SporeItem) => {
    setFormError(undefined);
    if (!signer || !client) return;
    try {
      const recipient = await parseRecipient(client, to[s.id] ?? "");
      await tx.prepare("Transfer Spore", async () => ({
        tx: await buildTransferSpore(signer, s.id, recipient.script),
        summary: [["Spore ID", s.id], ["To", recipient.toString()], ["Content", "unchanged (immutable)"]],
      }));
    } catch (err) {
      setFormError(message(err));
    }
  };

  const melt = async (s: SporeItem) => {
    if (!signer) return;
    await tx.prepare("Melt Spore", async () => ({
      tx: await buildMeltSpore(signer, s.id),
      summary: [["Spore ID", s.id], ["Effect", "Spore destroyed permanently"], ["Capacity returned", formatCkb(s.capacity) + " minus fee"]],
      confirmText: `MELT ${s.id.slice(2, 10)}`,
    }));
  };

  return (
    <section className="card span2" aria-labelledby="spg">
      <h2 id="spg">Spore gallery</h2>
      {error ? <ErrorNote error={error} /> : !spores ? <Loading what="Spores" /> : spores.length === 0 ? <Empty>No Spores owned by this account.</Empty> : (
        <div className="gallery">
          {spores.map(s => (
            <article key={s.id} className="spore">
              <header>
                <code title={s.id}>{shortHex(s.id)}</code>
                <Badge tone="ok">owned</Badge>
              </header>
              <div className="muted small">{s.contentType} · {formatCkb(s.capacity)}{s.clusterId ? ` · cluster ${shortHex(s.clusterId)}` : ""}</div>
              <SporeContent spore={s} />
              {mode === "wallet" && (
                <div className="spore-actions">
                  <input aria-label={`Transfer ${shortHex(s.id)} to`} placeholder="ckt1… recipient" value={to[s.id] ?? ""} onChange={e => setTo({ ...to, [s.id]: e.target.value })} />
                  <button onClick={() => transfer(s)} disabled={!ready}>Transfer</button>
                  <button className="danger" onClick={() => melt(s)} disabled={!ready}>Melt…</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {formError && <div className="note error" role="alert">{formError}</div>}
      {mode === "wallet" && (
        <form className="form inline" onSubmit={mint}>
          <h3>Mint a text Spore</h3>
          <label className="field"><span>Content type</span><input value={contentType} onChange={e => setContentType(e.target.value)} /></label>
          <label className="field grow"><span>Content (text, max 2 KB)</span><textarea value={content} onChange={e => setContent(e.target.value)} rows={2} /></label>
          <button className="primary" type="submit" disabled={!ready || !content}>Review mint</button>
        </form>
      )}
    </section>
  );
}

function DaoPanel() {
  const { client, rpcUrl, lock, signer, mode, tx, refreshKey } = useApp();
  const { data: positions, error } = useLoader(() => (client && lock ? listDaoPositions(client, rpcUrl, lock) : new Promise<never>(() => {})), `${lock?.hash()}:${refreshKey}`);
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState<string>();
  const ready = mode === "wallet" && canStart(tx.state.phase);

  const deposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    if (!signer) return;
    try {
      const shannons = parseUnits(amount, 8);
      await tx.prepare(`DAO deposit ${amount} CKB`, async () => ({
        tx: await buildDeposit(signer, shannons),
        summary: [["Deposit", formatCkb(shannons)], ["Locked for", "at least 180 epochs after withdrawal starts"], ["Compensation", "variable: offsets secondary issuance, not a fixed yield"]],
      }));
    } catch (err) {
      setFormError(message(err));
    }
  };

  const prepare = (p: DaoPosition) =>
    signer && tx.prepare("DAO withdraw (phase 1)", async () => ({
      tx: await buildWithdrawPrepare(signer, p),
      summary: [["Deposit", formatCkb(p.capacity)], ["Deposit block", BigInt(p.depositHeader.number).toString()], ["Effect", "compensation is fixed at the phase-1 block"]],
    }));

  const claim = (p: DaoPosition) =>
    signer && tx.prepare("DAO withdraw (phase 2)", async () => {
      const t = await buildClaim(signer, p);
      const received = t.outputs.reduce((s, o) => s + o.capacity, 0n);
      return { tx: t, summary: [["Principal", formatCkb(p.capacity)], ["Compensation", formatCkb(p.compensation)], ["You receive", formatCkb(received)], ["Fee", formatCkb(p.maxWithdraw - received)], ["Since", "0x" + p.claimSince!.toString(16)]] };
    });

  return (
    <section className="card span2" aria-labelledby="daoh">
      <h2 id="daoh">Nervos DAO</h2>
      {error ? <ErrorNote error={error} /> : !positions ? <Loading what="DAO cells" /> : positions.length === 0 ? <Empty>No DAO deposits.</Empty> : (
        <table>
          <thead><tr><th>State</th><th>Capacity</th><th>Deposit epoch</th><th>Compensation</th><th>Maturity</th><th>Action</th></tr></thead>
          <tbody>
            {positions.map(p => (
              <tr key={p.cell.outPoint.txHash + p.cell.outPoint.index}>
                <td><Badge tone={p.state === "DEPOSITED" ? "info" : "warn"}>{p.state}</Badge></td>
                <td className="num">{formatCkb(p.capacity)}</td>
                <td>{p.depositEpoch}</td>
                <td className="num">{formatCkb(p.compensation)}{p.state === "DEPOSITED" && <span className="muted small"> est. now</span>}</td>
                <td>
                  {p.state === "DEPOSITED" ? "-" : p.mature ? <Badge tone="ok">MATURE from {p.claimEpoch}</Badge> : <Badge tone="warn">PENDING_MATURITY · {p.remainingEpochs!.toFixed(2)} epochs (claim at {p.claimEpoch})</Badge>}
                </td>
                <td>
                  {mode === "wallet" && p.state === "DEPOSITED" && <button onClick={() => prepare(p)} disabled={!ready}>Start withdrawal</button>}
                  {mode === "wallet" && p.state === "WITHDRAWING" && <button onClick={() => claim(p)} disabled={!ready || !p.mature}>{p.mature ? "Withdraw" : "Not mature"}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {formError && <div className="note error" role="alert">{formError}</div>}
      {mode === "wallet" && (
        <form className="form inline" onSubmit={deposit}>
          <label className="field"><span>Deposit amount (CKB, min 102)</span><input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" /></label>
          <button className="primary" type="submit" disabled={!ready || !amount}>Review deposit</button>
        </form>
      )}
      <p className="muted small">Phase 2 needs an absolute-epoch since ≥ deposit epoch + 180·k. Pending withdrawals are never shown as completed.</p>
      <p className="muted small">Occupied DAO cell: 102 CKB · amounts use bigint shannons only.</p>
    </section>
  );
}
