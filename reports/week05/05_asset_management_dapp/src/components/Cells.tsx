import { useApp } from "../state/context";
import { formatCkb, shortHex } from "../services/format";
import { Empty, ErrorNote, Loading } from "./common";

export function Cells() {
  const { summary, loading, loadError, mode, refresh } = useApp();
  if (mode === "disconnected") return <Empty>Connect the dev wallet or watch an address.</Empty>;
  if (loadError) return <ErrorNote error={loadError} onRetry={refresh} />;
  if (loading || !summary) return <Loading what="live cells" />;
  return (
    <section className="card span2" aria-labelledby="cells">
      <h2 id="cells">Live cells ({summary.cells.length})</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Out point</th><th>Kind</th><th>Capacity</th><th>Occupied</th><th>Type</th><th>Data bytes</th></tr></thead>
          <tbody>
            {summary.cells.map(c => (
              <tr key={c.cell.outPoint.txHash + c.cell.outPoint.index}>
                <td><code>{shortHex(c.cell.outPoint.txHash)}:{c.cell.outPoint.index.toString()}</code></td>
                <td>{c.kind}</td>
                <td className="num">{formatCkb(c.capacity)}</td>
                <td className="num">{formatCkb(c.occupied)}</td>
                <td><code>{c.cell.cellOutput.type ? shortHex(c.cell.cellOutput.type.codeHash) : "-"}</code></td>
                <td className="num">{(c.cell.outputData.length - 2) / 2}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
