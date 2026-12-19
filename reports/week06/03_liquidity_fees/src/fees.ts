// Fiber routing fee rule (fnn 0.9, crates/fiber-lib/src/fiber/fee.rs):
//   fee = ceil(amount_to_next_hop * fee_rate / 1_000_000)
// fee_rate is the forwarding node's `tlc_fee_proportional_millionths` on its OUTBOUND
// channel (gossiped as `fee_rate` in graph_channels). The sender pays no fee to itself,
// and the final receiver charges nothing, so only intermediate hops add fees.

const MILLION = 1_000_000n;

export function forwardFee(amountToNextHop: bigint, feeRatePpm: bigint): bigint {
  if (amountToNextHop < 0n || feeRatePpm < 0n) throw new Error("amount and fee rate must be >= 0");
  const product = amountToNextHop * feeRatePpm;
  return product / MILLION + (product % MILLION > 0n ? 1n : 0n);
}

/**
 * Total fee for a route. `intermediateRates` lists each forwarding node's outbound fee rate,
 * ordered from the sender side to the receiver side (for Alice -> Bob -> Charlie: [Bob's rate]).
 * Fees are computed backwards because each hop charges on what the NEXT hop must receive.
 */
export function estimateRouteFee(amount: bigint, intermediateRates: bigint[]): bigint {
  let amountAtHop = amount;
  for (const rate of [...intermediateRates].reverse()) {
    amountAtHop += forwardFee(amountAtHop, rate);
  }
  return amountAtHop - amount;
}
