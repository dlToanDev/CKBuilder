import type { NetworkStatus } from "../services/api";
import { formatBalance } from "../services/format";

const X = { Toan1: 110, Toan2: 450, Toan3: 790 } as const;
const GOOD = "var(--color-good)";
const BAD = "var(--color-bad)";
const MUTED = "var(--color-muted)";
const INK = "var(--color-ink)";

/** Draws what the nodes reported. An unknown or missing channel is dashed, never solid. */
export function Topology({ network }: { network: NetworkStatus }) {
  const summary = [
    ...network.nodes.map((n) => `${n.name} is ${n.online ? "online" : "offline"}`),
    ...network.channels.map((c) => `${c.nodes.join(" to ")} channel: ${c.state ?? "unknown"}`),
  ].join(". ");
  return (
    <div className="overflow-x-auto">
      <svg viewBox={network.directToan1Toan3Channel ? "0 30 900 180" : "0 30 900 124"} role="img" aria-label={summary} className="mx-auto block w-full max-w-4xl min-w-160">
        {network.channels.map((channel) => {
          const [from, to] = channel.nodes;
          const x1 = X[from] + 78;
          const x2 = X[to] - 78;
          const middle = (x1 + x2) / 2;
          const send = channel.sides.find((s) => s.from === from);
          const color = channel.ready ? GOOD : BAD;
          return (
            <g key={channel.id}>
              <line x1={x1} y1={92} x2={x2 - 9} y2={92} stroke={color} strokeWidth={2} strokeDasharray={channel.ready ? undefined : "6 5"} />
              <path d={`M${x2 - 11} 86l10 6-10 6z`} fill={color} />
              <text x={middle} y={76} textAnchor="middle" fontSize={13} fontWeight={600} fill={INK}>
                {channel.state ?? "State unknown"}
              </text>
              <text x={middle} y={116} textAnchor="middle" fontSize={12} fill={MUTED}>
                {send ? `${formatBalance(send.outboundShannons)} can be sent` : "No liquidity data"}
              </text>
            </g>
          );
        })}
        {network.directToan1Toan3Channel && (
          <g>
            <path d={`M${X.Toan1} 142 C ${X.Toan1} 205 ${X.Toan3} 205 ${X.Toan3} 142`} fill="none" stroke={BAD} strokeWidth={2} strokeDasharray="6 5" />
            <text x={450} y={204} textAnchor="middle" fontSize={12} fontWeight={600} fill={BAD}>
              Unexpected direct channel
            </text>
          </g>
        )}
        {network.nodes.map((node) => {
          const x = X[node.name];
          return (
            <g key={node.name}>
              <rect x={x - 78} y={44} width={156} height={96} rx={8} fill="var(--color-surface)" stroke={node.online ? "var(--color-quiet)" : BAD} />
              <circle cx={x - 57} cy={67} r={4.5} fill={node.online ? GOOD : BAD} />
              <text x={x - 46} y={72} fontSize={15} fontWeight={600} fill={INK}>
                {node.name}
              </text>
              <text x={x - 62} y={97} fontSize={12.5} fill={MUTED}>
                {node.role}
              </text>
              <text x={x - 62} y={121} fontSize={12} fill={node.online ? MUTED : BAD}>
                {node.online ? `Online, ${node.latencyMs} ms` : node.error}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
