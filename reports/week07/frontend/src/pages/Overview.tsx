import { useState } from "react";
import { Link } from "react-router-dom";
import { ActivityChart, UsageChart } from "../components/charts";
import { TransactionDrawer } from "../components/TransactionDrawer";
import { TransactionTable } from "../components/TransactionTable";
import { Badge, Card, EmptyState, Loading, Notice, PageIntro } from "../components/ui";
import { useApi } from "../hooks/useApi";
import { useNetwork } from "../hooks/useNetwork";
import type { Activity, ActivityRange, Stats, TransactionPage } from "../services/api";
import { formatBalance, formatMs } from "../services/format";

const REFRESH = 5_000;
const RANGES: [ActivityRange, string][] = [["1h", "Last hour"], ["24h", "Last 24 hours"], ["7d", "Last 7 days"]];

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <p className="text-muted">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </div>
  );
}

function NetworkSummary() {
  const { data } = useNetwork();
  if (!data) return <Loading what="network status" />;
  return (
    <ul className="divide-y divide-line">
      {data.nodes.map((node) => (
        <li key={node.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <span><strong className="font-medium">{node.name}</strong> <span className="text-muted">{node.role}</span></span>
          <Badge tone={node.online ? "good" : "bad"}>{node.online ? "Online" : node.error}</Badge>
        </li>
      ))}
      {data.channels.map((channel) => (
        <li key={channel.id} className="px-4 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium">{channel.nodes.join(" → ")}</span>
            <Badge tone={channel.ready ? "good" : "bad"}>{channel.state ?? "Unknown"}</Badge>
          </div>
          {channel.sides[0] && <p className="mt-0.5 text-xs text-muted">{formatBalance(channel.sides[0].outboundShannons)} can be sent</p>}
        </li>
      ))}
    </ul>
  );
}

export function Overview() {
  const [range, setRange] = useState<ActivityRange>("24h");
  const [selected, setSelected] = useState<string | null>(null);
  const { data: stats, error } = useApi<Stats>("/api/dashboard/stats", REFRESH);
  const { data: activity } = useApi<Activity>(`/api/dashboard/activity?range=${range}`, REFRESH);
  const { data: recent } = useApi<TransactionPage>("/api/transactions?pageSize=8", REFRESH);
  const inRange = activity?.usage.reduce((n, u) => n + u.requests, 0) ?? 0;
  const empty = (
    <EmptyState title="No requests in this period">
      Send one from the <Link to="/playground" className="text-accent hover:underline">API Playground</Link> or run <code className="font-mono text-xs">npm run consumer</code>.
    </EmptyState>
  );
  return (
    <>
      <PageIntro title="Overview">Monitor your API payments and Fiber activity.</PageIntro>
      {error && <div className="mb-4"><Notice tone="bad">{error.message}</Notice></div>}
      {stats ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Total requests" value={stats.totalRequests.toLocaleString("en-US")} note={`${stats.awaitingPayment} awaiting payment`} />
          <Metric
            label="Paid requests"
            value={stats.paidRequests.toLocaleString("en-US")}
            note={stats.paymentSuccessRate === null ? "No decided payments yet" : `${Math.round(stats.paymentSuccessRate * 100)}% of decided payments succeeded`}
          />
          <Metric label="Revenue" value={`${stats.revenueCkb} CKB`} note={stats.routingFeesCkb === null ? "No routing fees recorded" : `Payers also spent ${stats.routingFeesCkb} CKB on routing`} />
          <Metric label="Average settlement time" value={formatMs(stats.averageSettlementMs)} note={`Measured on ${stats.paymentsWithKnownDuration} of ${stats.paidRequests} payments`} />
        </div>
      ) : (
        !error && <Loading what="metrics" />
      )}

      <div className="mt-6 mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Activity</h2>
        <select aria-label="Period" value={range} onChange={(e) => setRange(e.target.value as ActivityRange)} className="field">
          {RANGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="API requests" className="xl:col-span-2">{!activity ? <Loading what="activity" /> : inRange ? <ActivityChart activity={activity} /> : empty}</Card>
        <Card title="Usage by API">{!activity ? <Loading what="usage" /> : inRange ? <UsageChart usage={activity.usage} /> : empty}</Card>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
        <Card flush title="Recent transactions" className="xl:col-span-2" action={<Link to="/transactions" className="font-medium text-accent hover:underline">View all</Link>}>
          {!recent ? <Loading what="transactions" /> : recent.items.length ? <TransactionTable compact items={recent.items} onSelect={setSelected} /> : (
            <EmptyState title="No transactions yet">Paid and unpaid API requests will be listed here.</EmptyState>
          )}
        </Card>
        <Card flush title="Fiber network" action={<Link to="/network" className="font-medium text-accent hover:underline">Details</Link>}><NetworkSummary /></Card>
      </div>
      {selected && <TransactionDrawer requestId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
