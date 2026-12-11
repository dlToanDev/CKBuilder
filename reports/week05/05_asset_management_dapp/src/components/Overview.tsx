import { useEffect, useState } from "react";
import { useApp } from "../state/context";
import { formatCkb, formatUnits, shortHex } from "../services/format";
import { groupTokens } from "../services/tokens";
import { listDaoPositions, type DaoPosition } from "../services/dao";
import { message } from "../state/txFlow";
import { Empty, ErrorNote, Loading, Stat } from "./common";

export function Overview() {
  const { summary, loading, loadError, mode, refresh, client, rpcUrl, lock, refreshKey } = useApp();
  const [dao, setDao] = useState<DaoPosition[]>();
  const [daoError, setDaoError] = useState<string>();

  useEffect(() => {
    if (!client || !lock) return;
    let cancelled = false;
    listDaoPositions(client, rpcUrl, lock)
      .then(d => !cancelled && setDao(d))
      .catch(e => !cancelled && setDaoError(message(e)));
    return () => {
      cancelled = true;
    };
  }, [client, rpcUrl, lock, refreshKey]);

  if (mode === "disconnected") return <Empty>Connect the dev wallet or watch an address to see assets.</Empty>;
  if (loadError) return <ErrorNote error={loadError} onRetry={refresh} />;
  if (loading || !summary) return <Loading what="live cells" />;

  const tokens = groupTokens(summary.cells);
  return (
    <div className="grid">
      <section className="card span2" aria-labelledby="bal">
        <h2 id="bal">CKB balance</h2>
        <div className="stats">
          <Stat label="Total capacity" value={formatCkb(summary.total)} hint={`${summary.cells.length} live cells`} />
          <Stat label="Spendable (plain cells)" value={formatCkb(summary.spendable)} hint="no type script, empty data" />
          <Stat label="Held in assets" value={formatCkb(summary.inAssets)} hint="tokens, Spores, DAO, other" />
          <Stat label="Occupied (min. state)" value={formatCkb(summary.occupied)} hint="sum of occupied bytes" />
        </div>
      </section>

      <section className="card" aria-labelledby="tok">
        <h2 id="tok">Tokens</h2>
        {tokens.length === 0 ? <Empty>No sUDT/xUDT cells.</Empty> : (
          <ul className="list">
            {tokens.map(t => (
              <li key={t.typeHash}>
                <strong>{t.meta?.symbol ?? "Unknown"}</strong> {t.standard}{" "}
                <span className="num">{t.meta ? formatUnits(t.amount, t.meta.decimals) : `${t.amount} raw`}</span>
                <div className="muted small">{shortHex(t.typeHash)} · {t.cells} cell(s)</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="sp">
        <h2 id="sp">Spore</h2>
        <Stat label="Live Spores" value={String(summary.counts.spore)} hint={`${summary.counts.cluster} Cluster cell(s)`} />
      </section>

      <section className="card span2" aria-labelledby="dao">
        <h2 id="dao">Nervos DAO</h2>
        {daoError ? <ErrorNote error={daoError} /> : !dao ? <Loading what="DAO cells" /> : dao.length === 0 ? <Empty>No DAO cells.</Empty> : (
          <table>
            <thead><tr><th>State</th><th>Capacity</th><th>Compensation</th><th>Maturity</th></tr></thead>
            <tbody>
              {dao.map(p => (
                <tr key={p.cell.outPoint.txHash + p.cell.outPoint.index}>
                  <td>{p.state}</td>
                  <td className="num">{formatCkb(p.capacity)}</td>
                  <td className="num">{formatCkb(p.compensation)}{p.state === "DEPOSITED" ? " (if withdrawn now)" : ""}</td>
                  <td>{p.state === "DEPOSITED" ? "-" : p.mature ? "MATURE" : `PENDING (${p.remainingEpochs!.toFixed(2)} epochs)`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
