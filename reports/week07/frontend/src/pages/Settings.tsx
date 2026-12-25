import { Badge, Card, Loading, Notice, PageIntro, Row } from "../components/ui";
import { useApi } from "../hooks/useApi";
import { useNetwork } from "../hooks/useNetwork";
import type { Settings } from "../services/api";

export function SettingsPage() {
  const { data, error } = useApi<Settings>("/api/settings", 10_000);
  const { data: network } = useNetwork();
  if (!data) return error ? <Notice tone="bad">{error.message}</Notice> : <Loading what="settings" />;
  const { gateway, demoPayer, database } = data;
  return (
    <>
      <PageIntro title="Settings">Read-only view of the running gateway. Change values in <code className="font-mono text-xs">.env</code> and restart.</PageIntro>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Gateway">
          <dl>
            <Row label="Network">{data.network}</Row>
            <Row label="Environment">{data.environment}</Row>
            <Row label="Address"><span className="font-mono text-xs">{gateway.address}</span></Row>
            <Row label="Version">{data.version}</Row>
            <Row label="Invoice lifetime">{gateway.invoiceExpirySeconds / 60} minutes</Row>
            <Row label="Node timeout">{gateway.rpcTimeoutMs / 1000} s</Row>
            <Row label="API rate limit">{gateway.rateLimitPerMinute.api} requests per minute</Row>
          </dl>
        </Card>
        <Card title="API prices">
          <dl>
            {data.prices.map((p) => (
              <Row key={p.id} label={p.name}>{p.priceCkb} CKB <span className="text-muted">({Number(p.priceShannons).toLocaleString("en-US")} shannons)</span></Row>
            ))}
          </dl>
        </Card>
        <Card title="Health">
          <dl>
            <Row label={`Database (${database.engine})`}><Badge tone={database.ok ? "good" : "bad"}>{database.ok ? "Healthy" : "Problem found"}</Badge></Row>
            {network?.nodes.map((n) => (
              <Row key={n.name} label={`${n.name}'s node`}><Badge tone={n.online ? "good" : "bad"}>{n.online ? "Online" : n.error}</Badge></Row>
            ))}
            {network && <Row label="CKB node"><Badge tone={network.ckb.online ? "good" : "bad"}>{network.ckb.online ? "Online" : "Offline"}</Badge></Row>}
          </dl>
        </Card>
        <Card title="Demo payer" action={<Badge tone={demoPayer.enabled ? "warn" : "plain"}>{demoPayer.enabled ? "On, Devnet only" : "Off"}</Badge>}>
          <p className="text-muted">
            {demoPayer.enabled
              ? "The gateway may pay invoices from Toan1's local test node. This works only while the gateway and all nodes use loopback addresses."
              : `Payments from Toan1's node are refused: ${demoPayer.blockedBy}.`}
          </p>
        </Card>
      </div>
    </>
  );
}
