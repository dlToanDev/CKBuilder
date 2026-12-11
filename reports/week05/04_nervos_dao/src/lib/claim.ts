import { ccc } from "@ckb-ccc/core";

import { rpc } from "./devnet";
import { absoluteEpochSince, daoOccupiedCapacity, decodeDaoField, epochFromHeader, maximumWithdraw, minimalSinceEpoch } from "./dao";

export type WithdrawRef = {
  txHash: string;
  outputIndex: number;
  depositOutPoint: { txHash: string; index: number };
  depositBlockHash: string;
};

export async function claimContext(w: WithdrawRef) {
  const wtx = await rpc("get_transaction", [w.txHash]);
  if (wtx.tx_status.status !== "committed") throw new Error("Phase 1 is not committed");
  const withdrawHeader = await rpc("get_header", [wtx.tx_status.block_hash]);
  const depositHeader = await rpc("get_header", [w.depositBlockHash]);
  const minimal = minimalSinceEpoch(epochFromHeader(depositHeader.epoch), epochFromHeader(withdrawHeader.epoch));
  const capacity = BigInt(wtx.transaction.outputs[w.outputIndex].capacity);
  const max = maximumWithdraw(
    capacity,
    daoOccupiedCapacity().shannons,
    decodeDaoField(depositHeader.dao).ar,
    decodeDaoField(withdrawHeader.dao).ar
  );
  return { depositHeader, withdrawHeader, minimal, since: absoluteEpochSince(minimal), capacity, max };
}

/**
 * Phase 2 (RFC 0023): spend the withdrawing cell with an absolute-epoch
 * since, header_deps = [deposit block, phase-1 block], and the deposit
 * header's index (u64 LE) in the witness input_type. Output receives
 * principal + compensation - fee (CCC adds the DAO profit when balancing).
 */
export async function buildClaimTx(
  client: ccc.Client,
  signer: ccc.Signer,
  w: WithdrawRef,
  opts: {
    since?: bigint;
    headerDeps?: ccc.HexLike[];
    depositHeaderIndex?: bigint;
    to?: ccc.Script;
  } = {}
) {
  const ctx = await claimContext(w);
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const to = opts.to ?? (await signer.getRecommendedAddressObj()).script;

  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: { txHash: w.txHash, index: w.outputIndex }, since: opts.since ?? ctx.since }],
    headerDeps: opts.headerDeps ?? [ctx.depositHeader.hash, ctx.withdrawHeader.hash],
  });
  tx.setWitnessArgsAt(0, ccc.WitnessArgs.from({ inputType: ccc.numLeToBytes(opts.depositHeaderIndex ?? 0n, 8) }));
  await tx.addCellDepInfos(client, dao.cellDeps);
  // Single output: CCC's fee completion counts the DAO profit as input capacity
  await tx.completeFeeChangeToLock(signer, to);
  return { tx, ctx };
}
