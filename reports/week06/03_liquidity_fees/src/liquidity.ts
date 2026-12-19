// Channel liquidity seen from one side of a channel.
//
// local_balance   what this node owns inside the channel
// remote_balance  what the peer owns inside the channel
// offered_tlc     amount locked in this node's in-flight outgoing payments. fnn 0.9 keeps
//                 it inside local_balance until the TLC settles (checked on devnet with a
//                 hold invoice), so it is subtracted to get the spendable outbound amount.
//
// None of this is the node's on-chain wallet balance: CKB sitting in the wallet cannot
// be spent through a channel until it is put into a channel by a funding transaction.

import { fromHex } from "../../shared/amounts.js";
import type { Channel, FiberClient } from "../../shared/fiber.js";
import type { NamedNode } from "../../shared/config.js";
import { JsonRpcClient } from "../../shared/rpc.js";

export interface ChannelSide {
  node: string;
  peer: string;
  channelId: string;
  state: string;
  enabled: boolean;
  local: bigint;
  remote: bigint;
  offeredTlc: bigint;
  receivedTlc: bigint;
  outbound: bigint;
  feeRatePpm: bigint;
}

export function channelSide(nodeName: string, peerName: string, channel: Channel): ChannelSide {
  const local = fromHex(channel.local_balance);
  const offeredTlc = fromHex(channel.offered_tlc_balance);
  return {
    node: nodeName,
    peer: peerName,
    channelId: channel.channel_id,
    state: channel.state.state_name,
    enabled: channel.enabled,
    local,
    remote: fromHex(channel.remote_balance),
    offeredTlc,
    receivedTlc: fromHex(channel.received_tlc_balance),
    outbound: local - offeredTlc,
    feeRatePpm: fromHex(channel.tlc_fee_proportional_millionths),
  };
}

/** Reads every channel of every node, so each channel shows up once per side. */
export async function inspectLiquidity(nodes: NamedNode[]): Promise<ChannelSide[]> {
  const infos = await Promise.all(nodes.map((n) => n.client.nodeInfo()));
  const nameOf = new Map(infos.map((info, i) => [info.pubkey, nodes[i].name]));
  const sides: ChannelSide[] = [];
  for (const node of nodes) {
    for (const channel of await node.client.listChannels()) {
      sides.push(channelSide(node.name, nameOf.get(channel.pubkey) ?? channel.pubkey.slice(0, 10), channel));
    }
  }
  return sides;
}

export function findSide(sides: ChannelSide[], node: string, peer: string): ChannelSide {
  const side = sides.find((s) => s.node === node && s.peer === peer);
  if (!side) throw new Error(`No channel ${node} -> ${peer}`);
  return side;
}

/** On-chain wallet balance of a Fiber node, read from the CKB indexer. */
export async function onChainBalance(node: FiberClient, ckbRpcUrl: string): Promise<bigint> {
  const info = await node.rpc.call<{ default_funding_lock_script: unknown }>("node_info");
  const ckb = new JsonRpcClient(ckbRpcUrl);
  const result = await ckb.call<{ capacity: string }>("get_cells_capacity", [
    { script: info.default_funding_lock_script, script_type: "lock" },
  ]);
  return fromHex(result.capacity);
}
