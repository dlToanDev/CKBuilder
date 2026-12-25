// Read-only look at a settled payment from the payer's side. The merchant node cannot know
// the routing fee, so on the local Devnet it is read from Toan1's node. This never decides
// whether a request is paid: that comes from the merchant node alone.

import type { Nodes } from "./nodes.js";
import { findChannelWith, forwardFee, fromHex } from "./week06.js";

export interface PayerView {
  submittedAt: number;
  fee: bigint;
  /** null when the available evidence does not prove which way the payment went. */
  route: { hops: string[]; basis: string } | null;
}

export type PayerObserver = (paymentHash: string, amount: bigint) => Promise<PayerView | null>;

export function createPayerObserver({ toan1, toan2, toan3 }: Pick<Nodes, "toan1" | "toan2" | "toan3">): PayerObserver {
  return async (paymentHash, amount) => {
    const payment = await toan1.getPayment(paymentHash);
    const fee = fromHex(payment.fee);
    const [toan2Info, toan3Info, toan1Channels, toan2Channels] = await Promise.all([
      toan2.nodeInfo(),
      toan3.nodeInfo(),
      toan1.listChannels(),
      toan2.listChannels(),
    ]);
    const direct = toan1Channels.some((c) => c.pubkey === toan3Info.pubkey);
    const first = findChannelWith(toan1Channels, toan2Info.pubkey);
    const second = findChannelWith(toan2Channels, toan3Info.pubkey);
    // fnn 0.9.0-rc7 does not return the route, so it is derived from two facts.
    const proven =
      !direct && first && second && fee > 0n && fee === forwardFee(amount, fromHex(second.tlc_fee_proportional_millionths));
    return {
      submittedAt: Number(fromHex(payment.created_at)),
      fee,
      route: proven
        ? {
            hops: ["Toan1", "Toan2", "Toan3"],
            basis: "Toan1 has no channel to Toan3, and the fee equals Toan2's forwarding fee",
          }
        : null,
    };
  };
}
