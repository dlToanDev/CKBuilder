import { channelSide, fromHex, type Channel, type FiberClient, type NodeInfo } from "./week06.js";
import type { Nodes } from "./nodes.js";

export type NodeName = "Toan1" | "Toan2" | "Toan3";

export interface NodeStatus {
  name: NodeName;
  role: string;
  online: boolean;
  version: string | null;
  pubkey: string | null;
  peers: number | null;
  latencyMs: number | null;
  error: string | null;
}

export interface LinkSide {
  from: NodeName;
  to: NodeName;
  outboundShannons: string;
  feeRatePpm: number;
  enabled: boolean;
}

export interface LinkStatus {
  id: string;
  nodes: [NodeName, NodeName];
  peerConnected: boolean | null;
  /** null when the state could not be read because a node is offline. */
  state: string | null;
  ready: boolean;
  channelId: string | null;
  isPublic: boolean | null;
  sides: LinkSide[];
}

export interface NetworkStatus {
  status: "operational" | "degraded" | "unavailable";
  problems: string[];
  checkedAt: string;
  ckb: { online: boolean; tipBlock: number | null; error: string | null };
  nodes: NodeStatus[];
  channels: LinkStatus[];
  /** null when it could not be checked. */
  directToan1Toan3Channel: boolean | null;
}

const ROLES: Record<NodeName, string> = { Toan1: "API Consumer", Toan2: "Routing Node", Toan3: "API Provider" };

interface Probe {
  name: NodeName;
  info: NodeInfo | null;
  channels: Channel[];
  peers: string[];
  status: NodeStatus;
}

async function probe(name: NodeName, client: FiberClient): Promise<Probe> {
  const started = performance.now();
  try {
    const info = await client.nodeInfo();
    const latencyMs = Math.round(performance.now() - started);
    const [channels, peers] = await Promise.all([client.listChannels(), client.listPeers()]);
    return {
      name,
      info,
      channels,
      peers: peers.map((p) => p.pubkey),
      status: { name, role: ROLES[name], online: true, version: info.version, pubkey: info.pubkey, peers: peers.length, latencyMs, error: null },
    };
  } catch (error) {
    const reason = (error as Error).name === "RpcTimeoutError" ? "RPC timeout" : "RPC unreachable";
    return {
      name,
      info: null,
      channels: [],
      peers: [],
      status: { name, role: ROLES[name], online: false, version: null, pubkey: null, peers: null, latencyMs: null, error: reason },
    };
  }
}

function describeLink(a: Probe, b: Probe): LinkStatus {
  const base = { id: `${a.name}-${b.name}`.toLowerCase(), nodes: [a.name, b.name] as [NodeName, NodeName] };
  const views = [
    { own: a, peer: b },
    { own: b, peer: a },
  ];
  const found = views.flatMap(({ own, peer }) => {
    const candidates = own.channels.filter((c) => c.pubkey === peer.info?.pubkey);
    const channel = candidates.find((c) => c.state.state_name === "ChannelReady") ?? candidates[0];
    return channel ? [{ own, peer, channel }] : [];
  });
  const bothOnline = Boolean(a.info && b.info);
  const first = found[0]?.channel;
  return {
    ...base,
    peerConnected: bothOnline ? a.peers.includes(b.info!.pubkey) : null,
    state: first ? first.state.state_name : bothOnline ? "No channel" : null,
    ready: bothOnline && found.length === 2 && found.every(({ channel }) => channel.state.state_name === "ChannelReady" && channel.enabled),
    channelId: first?.channel_id ?? null,
    isPublic: first?.is_public ?? null,
    sides: found.map(({ own, peer, channel }) => {
      const side = channelSide(own.name, peer.name, channel);
      return {
        from: own.name,
        to: peer.name,
        outboundShannons: side.outbound.toString(),
        feeRatePpm: Number(side.feeRatePpm),
        enabled: side.enabled,
      };
    }),
  };
}

export async function readNetworkStatus(nodes: Nodes): Promise<NetworkStatus> {
  const [toan1, toan2, toan3, ckb] = await Promise.all([
    probe("Toan1", nodes.toan1),
    probe("Toan2", nodes.toan2),
    probe("Toan3", nodes.toan3),
    nodes.ckb.call<string>("get_tip_block_number").then(
      (tip) => ({ online: true, tipBlock: Number(fromHex(tip)), error: null }),
      () => ({ online: false, tipBlock: null, error: "RPC unreachable" }),
    ),
  ]);
  const probes = [toan1, toan2, toan3];
  const channels = [describeLink(toan1, toan2), describeLink(toan2, toan3)];
  const direct =
    toan1.info && toan3.info
      ? toan1.channels.some((c) => c.pubkey === toan3.info!.pubkey) || toan3.channels.some((c) => c.pubkey === toan1.info!.pubkey)
      : null;

  const problems = [
    ...probes.filter((p) => !p.status.online).map((p) => `${p.name}: ${p.status.error}`),
    ...(ckb.online ? [] : ["CKB node: RPC unreachable"]),
    ...channels.filter((c) => !c.ready).map((c) => `${c.nodes.join("–")} channel is not ready (${c.state ?? "unknown"})`),
    ...(direct ? ["A direct Toan1–Toan3 channel exists, so payments may skip Toan2"] : []),
  ];
  const online = probes.filter((p) => p.status.online).length;
  return {
    status: online === 0 ? "unavailable" : problems.length ? "degraded" : "operational",
    problems,
    checkedAt: new Date().toISOString(),
    ckb,
    nodes: probes.map((p) => p.status),
    channels,
    directToan1Toan3Channel: direct,
  };
}

/** Shares one reading between callers for a moment, so open browser tabs do not flood the nodes. */
export function cachedNetworkStatus(read: () => Promise<NetworkStatus>, ttlMs = 2_000): () => Promise<NetworkStatus> {
  let last: { at: number; value: Promise<NetworkStatus> } | null = null;
  return () => {
    if (!last || Date.now() - last.at > ttlMs) last = { at: Date.now(), value: read() };
    return last.value;
  };
}
