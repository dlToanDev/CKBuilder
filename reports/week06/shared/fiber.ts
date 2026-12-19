// Typed wrapper around the Fiber node (fnn 0.9.0-rc7) JSON-RPC methods used this week.
// Method and field names follow the fnn RPC README and were checked against the
// responses of the running nodes. Only the fields the lessons read are typed.

import { JsonRpcClient } from "./rpc.js";
import { fromHex, toHex } from "./amounts.js";

export type InvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

export interface NodeInfo {
  version: string;
  pubkey: string;
  addresses: string[];
  channel_count: string;
  peers_count: string;
  tlc_fee_proportional_millionths: string;
}

export interface Channel {
  channel_id: string;
  channel_outpoint: string | null;
  pubkey: string; // the peer's pubkey
  is_public: boolean;
  is_one_way?: boolean;
  enabled: boolean;
  state: { state_name: string; state_flags?: unknown };
  local_balance: string;
  remote_balance: string;
  offered_tlc_balance: string;
  received_tlc_balance: string;
  tlc_fee_proportional_millionths: string;
  tlc_expiry_delta: string;
}

export interface ChannelUpdateInfo {
  enabled: boolean;
  fee_rate: string;
  tlc_expiry_delta: string;
  tlc_minimum_value: string;
}

export interface GraphChannel {
  channel_outpoint: string;
  node1: string;
  node2: string;
  capacity: string;
  update_info_of_node1: ChannelUpdateInfo | null;
  update_info_of_node2: ChannelUpdateInfo | null;
}

export interface Invoice {
  currency: string;
  amount: string | null;
  data: {
    timestamp: string; // milliseconds since epoch
    payment_hash: string;
    attrs: Record<string, unknown>[];
  };
}

export interface InvoiceResult {
  invoice_address: string;
  invoice: Invoice;
  status?: InvoiceStatus;
}

export interface Payment {
  payment_hash: string;
  status: PaymentStatus;
  created_at: string;
  last_updated_at: string;
  failed_error: string | null;
  fee: string;
}

export interface RouterHop {
  target: string;
  channel_outpoint: string;
  amount_received: string;
  incoming_tlc_expiry: string;
}

export interface NewInvoiceInput {
  amount: bigint;
  description?: string;
  expirySeconds?: bigint;
  /** Set exactly one of preimage / paymentHash. A hash without a preimage makes a hold invoice. */
  preimage?: string;
  paymentHash?: string;
  /** Hash used for paymentHash. "sha256" lets us compute hold-invoice hashes with node:crypto. */
  hashAlgorithm?: "ckb_hash" | "sha256";
}

export interface SendPaymentInput {
  invoice?: string;
  targetPubkey?: string;
  amount?: bigint;
  keysend?: boolean;
  dryRun?: boolean;
  maxFeeAmount?: bigint;
  timeoutSeconds?: bigint;
}

export class FiberClient {
  readonly rpc: JsonRpcClient;

  constructor(readonly url: string, timeoutMs?: number) {
    this.rpc = new JsonRpcClient(url, timeoutMs);
  }

  nodeInfo() {
    return this.rpc.call<NodeInfo>("node_info");
  }

  async listPeers() {
    return (await this.rpc.call<{ peers: { pubkey: string; address: string }[] }>("list_peers")).peers;
  }

  connectPeer(address: string) {
    return this.rpc.call<null>("connect_peer", [{ address }]);
  }

  async listChannels(peerPubkey?: string) {
    const params = peerPubkey ? { pubkey: peerPubkey } : {};
    return (await this.rpc.call<{ channels: Channel[] }>("list_channels", [params])).channels;
  }

  openChannel(peerPubkey: string, fundingAmount: bigint) {
    return this.rpc.call<{ temporary_channel_id: string }>("open_channel", [
      { pubkey: peerPubkey, funding_amount: toHex(fundingAmount), public: true },
    ]);
  }

  async graphNodes() {
    return (await this.rpc.call<{ nodes: { pubkey: string }[] }>("graph_nodes", [{}])).nodes;
  }

  async graphChannels() {
    return (await this.rpc.call<{ channels: GraphChannel[] }>("graph_channels", [{}])).channels;
  }

  /** Changes this node's own policy for one channel; peers learn it through gossip. */
  updateChannel(channelId: string, update: { enabled?: boolean; feeRatePpm?: bigint }) {
    const params: Record<string, unknown> = { channel_id: channelId };
    if (update.enabled !== undefined) params.enabled = update.enabled;
    if (update.feeRatePpm !== undefined) params.tlc_fee_proportional_millionths = toHex(update.feeRatePpm);
    return this.rpc.call<null>("update_channel", [params]);
  }

  newInvoice(input: NewInvoiceInput) {
    const params: Record<string, unknown> = { amount: toHex(input.amount), currency: "Fibd" };
    if (input.description) params.description = input.description;
    if (input.expirySeconds !== undefined) params.expiry = toHex(input.expirySeconds);
    if (input.preimage) params.payment_preimage = input.preimage;
    if (input.paymentHash) params.payment_hash = input.paymentHash;
    if (input.hashAlgorithm) params.hash_algorithm = input.hashAlgorithm;
    return this.rpc.call<InvoiceResult>("new_invoice", [params]);
  }

  getInvoice(paymentHash: string) {
    return this.rpc.call<Required<InvoiceResult>>("get_invoice", [{ payment_hash: paymentHash }]);
  }

  async parseInvoice(invoiceAddress: string) {
    return (await this.rpc.call<{ invoice: Invoice }>("parse_invoice", [{ invoice: invoiceAddress }])).invoice;
  }

  cancelInvoice(paymentHash: string) {
    return this.rpc.call<Required<InvoiceResult>>("cancel_invoice", [{ payment_hash: paymentHash }]);
  }

  settleInvoice(paymentHash: string, preimage: string) {
    return this.rpc.call<null>("settle_invoice", [{ payment_hash: paymentHash, payment_preimage: preimage }]);
  }

  sendPayment(input: SendPaymentInput) {
    const params: Record<string, unknown> = {};
    if (input.invoice) params.invoice = input.invoice;
    if (input.targetPubkey) params.target_pubkey = input.targetPubkey;
    if (input.amount !== undefined) params.amount = toHex(input.amount);
    if (input.keysend) params.keysend = true;
    if (input.dryRun) params.dry_run = true;
    if (input.maxFeeAmount !== undefined) params.max_fee_amount = toHex(input.maxFeeAmount);
    if (input.timeoutSeconds !== undefined) params.timeout = toHex(input.timeoutSeconds);
    return this.rpc.call<Payment>("send_payment", [params]);
  }

  getPayment(paymentHash: string) {
    return this.rpc.call<Payment>("get_payment", [{ payment_hash: paymentHash }]);
  }

  /** Asks the node to build a route through the given hops (does not send anything). */
  async buildRouter(amount: bigint, hopPubkeys: string[]) {
    const params = { amount: toHex(amount), hops_info: hopPubkeys.map((pubkey) => ({ pubkey })) };
    return (await this.rpc.call<{ router_hops: RouterHop[] }>("build_router", [params])).router_hops;
  }

  sendPaymentWithRouter(router: RouterHop[], options: { invoice?: string; keysend?: boolean }) {
    const params: Record<string, unknown> = { router };
    if (options.invoice) params.invoice = options.invoice;
    if (options.keysend) params.keysend = true;
    return this.rpc.call<Payment>("send_payment_with_router", [params]);
  }
}

// ---- small helpers on top of the raw RPC ----

export function invoiceAmount(invoice: Invoice): bigint {
  return fromHex(invoice.amount);
}

function invoiceAttr(invoice: Invoice, key: string): unknown {
  return invoice.data.attrs.find((attr) => key in attr)?.[key];
}

export function invoiceDescription(invoice: Invoice): string | undefined {
  return invoiceAttr(invoice, "description") as string | undefined;
}

export function invoicePayee(invoice: Invoice): string | undefined {
  return invoiceAttr(invoice, "payee_public_key") as string | undefined;
}

/**
 * Expiry time in ms since epoch, or undefined when the invoice has no expiry attribute.
 * `timestamp` is milliseconds and `expiry_time` is seconds in fnn 0.9.
 */
export function invoiceExpiresAt(invoice: Invoice): number | undefined {
  const expiry = invoiceAttr(invoice, "expiry_time") as string | undefined;
  if (!expiry) return undefined;
  return Number(fromHex(invoice.data.timestamp)) + Number(fromHex(expiry)) * 1000;
}

export const FINAL_PAYMENT_STATUSES: PaymentStatus[] = ["Success", "Failed"];

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls get_payment until the payment is Success or Failed, or the wait runs out. */
export async function waitForPaymentResult(
  node: FiberClient,
  paymentHash: string,
  maxWaitMs = 30_000,
  pollMs = 500,
): Promise<Payment> {
  const deadline = Date.now() + maxWaitMs;
  let payment = await node.getPayment(paymentHash);
  while (!FINAL_PAYMENT_STATUSES.includes(payment.status) && Date.now() < deadline) {
    await sleep(pollMs);
    payment = await node.getPayment(paymentHash);
  }
  return payment;
}

export function findChannelWith(channels: Channel[], peerPubkey: string): Channel | undefined {
  return channels.find((c) => c.pubkey === peerPubkey && c.state.state_name === "ChannelReady");
}
