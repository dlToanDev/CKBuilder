import type { TransactionPage } from "../services/api";
import { API_NAMES, formatMs, formatTime, shortHash } from "../services/format";
import { Hash, StatusBadge } from "./ui";

export function TransactionTable({ items, onSelect, compact }: { compact?: boolean; items: TransactionPage["items"]; onSelect: (requestId: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {["Request ID", "API", "Payment hash"].map((h) => (
              <th key={h} className="th">{h}</th>
            ))}
            <th className="th text-right!">Amount</th>
            {!compact && <th className="th text-right!">Fee</th>}
            <th className="th">Status</th>
            <th className="th text-right!">Duration</th>
            <th className="th">Created</th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {items.map((t) => (
            <tr key={t.requestId} className="hover:bg-canvas">
              <td className="td">
                <button type="button" title={t.requestId} onClick={() => onSelect(t.requestId)} className="font-mono text-xs font-medium text-accent hover:underline">
                  {shortHash(t.requestId, 10, 4)}
                </button>
              </td>
              <td className="td">{API_NAMES[t.api]}</td>
              <td className="td">{t.paymentHash ? <Hash value={t.paymentHash} label="payment hash" /> : "—"}</td>
              <td className="td text-right tabular-nums">{t.amountCkb} CKB</td>
              {!compact && <td className="td text-right text-muted tabular-nums">{t.feeCkb === null ? "—" : `${t.feeCkb} CKB`}</td>}
              <td className="td"><StatusBadge status={t.status} /></td>
              <td className="td text-right tabular-nums">{formatMs(t.durationMs)}</td>
              <td className="td text-muted tabular-nums">{formatTime(t.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
