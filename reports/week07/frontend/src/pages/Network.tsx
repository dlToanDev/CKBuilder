import { Topology } from "../components/Topology";
import { Badge, Card, Hash, Loading, Notice, PageIntro, Row } from "../components/ui";
import { useNetwork } from "../hooks/useNetwork";
import { formatBalance, formatTime } from "../services/format";

export function Network() {
  const { data, error } = useNetwork();
  if (!data) return error ? <Notice tone="bad">{error.message}</Notice> : <Loading what="network status" />;
  return (
    <>
      <PageIntro title="Fiber Network">Live state of the three local nodes and the channels between them.</PageIntro>
      {(error || data.problems.length > 0) && (
        <div className="mb-4">
          <Notice tone="bad">
            {error ? `${error.message} The data below is from ${formatTime(data.checkedAt)}.` : (
              <ul>{data.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            )}
          </Notice>
        </div>
      )}
      <Card title="Payment route" action={<span className="text-xs text-muted">Checked {formatTime(data.checkedAt)}</span>}>
        <Topology network={data} />
        <p className="mt-2 text-center text-xs text-muted">
          {data.directToan1Toan3Channel === false
            ? "Toan1 has no channel to Toan3, so every payment has to be forwarded by Toan2."
            : data.directToan1Toan3Channel ? "Close the direct Toan1–Toan3 channel to restore the multi-hop demo." : "It could not be checked whether a direct Toan1–Toan3 channel exists."}
        </p>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {data.nodes.map((node) => (
          <Card key={node.name} title={node.name} action={<Badge tone={node.online ? "good" : "bad"}>{node.online ? "Online" : "Offline"}</Badge>}>
            <dl>
              <Row label="Role">{node.role}</Row>
              <Row label="RPC">{node.online ? `Healthy, ${node.latencyMs} ms` : node.error}</Row>
              <Row label="Fiber version">{node.version ?? "—"}</Row>
              <Row label="Connected peers">{node.peers ?? "—"}</Row>
              <Row label="Public key">{node.pubkey ? <Hash value={node.pubkey} label="public key" /> : "—"}</Row>
            </dl>
          </Card>
        ))}
      </div>
      <Card flush title="Channels" className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                {["Direction", "State", "Channel ID", "Peers"].map((h) => <th key={h} className="th">{h}</th>)}
                <th className="th text-right!">Available liquidity</th>
                <th className="th text-right!">Forwarding fee</th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {data.channels.flatMap((channel) =>
                (channel.sides.length ? channel.sides : [null]).map((side, i) => (
                  <tr key={`${channel.id}-${i}`}>
                    <td className="td font-medium">{side ? `${side.from} → ${side.to}` : channel.nodes.join(" – ")}</td>
                    <td className="td"><Badge tone={channel.ready ? "good" : "bad"}>{channel.state ?? "Unknown"}</Badge></td>
                    <td className="td">{channel.channelId ? <Hash value={channel.channelId} label="channel ID" /> : "—"}</td>
                    <td className="td">{channel.peerConnected === null ? "Unknown" : channel.peerConnected ? "Connected" : "Disconnected"}</td>
                    <td className="td text-right tabular-nums">{side ? formatBalance(side.outboundShannons) : "—"}</td>
                    <td className="td text-right tabular-nums">{side ? `${side.feeRatePpm / 10_000}% (${side.feeRatePpm} ppm)` : "—"}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-4 text-xs text-muted">CKB node: {data.ckb.online ? `online, tip block ${data.ckb.tipBlock}` : data.ckb.error}. Fees apply only to payments a node forwards.</p>
    </>
  );
}
