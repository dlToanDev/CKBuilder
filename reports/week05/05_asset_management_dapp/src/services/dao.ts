import { ccc } from "@ckb-ccc/core";
import { rawRpc } from "./client";
import {
  DEPOSIT_DATA,
  absoluteEpochSince,
  daoOccupiedCapacity,
  decodeDaoField,
  encodeWithdrawData,
  epochFromHeader,
  epochReached,
  epochToString,
  epochValue,
  maximumWithdraw,
  minimalSinceEpoch,
  type EpochParts,
} from "./dao-math";

type RpcHeader = { hash: string; number: string; epoch: string; dao: string };

export type DaoPosition = {
  state: "DEPOSITED" | "WITHDRAWING";
  cell: ccc.Cell;
  capacity: bigint;
  depositHeader: RpcHeader;
  depositEpoch: string;
  /** Phase-1 block (WITHDRAWING only) */
  withdrawHeader?: RpcHeader;
  /** Max withdraw if phase 1 happened at the current tip (DEPOSITED) or at the phase-1 block (WITHDRAWING) */
  maxWithdraw: bigint;
  compensation: bigint;
  claimEpoch?: string;
  claimSince?: bigint;
  mature?: boolean;
  remainingEpochs?: number;
};

async function headerOfTx(rpcUrl: string, txHash: string) {
  const tx = await rawRpc<{ tx_status: { status: string; block_hash: string } }>(rpcUrl, "get_transaction", [txHash]);
  if (tx.tx_status.status !== "committed") throw new Error(`Transaction ${txHash} not committed`);
  return rawRpc<RpcHeader>(rpcUrl, "get_header", [tx.tx_status.block_hash]);
}

export async function listDaoPositions(client: ccc.Client, rpcUrl: string, lock: ccc.Script): Promise<DaoPosition[]> {
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const type = ccc.Script.from({ codeHash: dao.codeHash, hashType: dao.hashType, args: "0x" });
  const tip = await rawRpc<RpcHeader>(rpcUrl, "get_tip_header");
  const tipEpoch = epochFromHeader(tip.epoch);
  const occupied = daoOccupiedCapacity().shannons;
  const out: DaoPosition[] = [];

  for await (const cell of client.findCells({ script: lock, scriptType: "lock", scriptSearchMode: "exact", filter: { script: type }, withData: true })) {
    if (!cell.cellOutput.type?.eq(type)) continue;
    const blockNumber = ccc.numLeFromBytes(ccc.bytesFrom(cell.outputData));
    const capacity = cell.cellOutput.capacity;

    if (blockNumber === 0n) {
      const depositHeader = await headerOfTx(rpcUrl, cell.outPoint.txHash);
      const m = maximumWithdraw(capacity, occupied, decodeDaoField(depositHeader.dao).ar, decodeDaoField(tip.dao).ar);
      out.push({
        state: "DEPOSITED", cell, capacity, depositHeader,
        depositEpoch: epochToString(epochFromHeader(depositHeader.epoch)),
        maxWithdraw: m.max, compensation: m.compensation,
      });
    } else {
      const withdrawHeader = await headerOfTx(rpcUrl, cell.outPoint.txHash);
      const depositHeader = await rawRpc<RpcHeader>(rpcUrl, "get_header_by_number", ["0x" + blockNumber.toString(16)]);
      const m = maximumWithdraw(capacity, occupied, decodeDaoField(depositHeader.dao).ar, decodeDaoField(withdrawHeader.dao).ar);
      const minimal: EpochParts = minimalSinceEpoch(epochFromHeader(depositHeader.epoch), epochFromHeader(withdrawHeader.epoch));
      const mature = epochReached(tipEpoch, minimal);
      out.push({
        state: "WITHDRAWING", cell, capacity, depositHeader, withdrawHeader,
        depositEpoch: epochToString(epochFromHeader(depositHeader.epoch)),
        maxWithdraw: m.max, compensation: m.compensation,
        claimEpoch: epochToString(minimal), claimSince: absoluteEpochSince(minimal), mature,
        remainingEpochs: mature ? 0 : epochValue(minimal) - epochValue(tipEpoch),
      });
    }
  }
  return out;
}

export async function buildDeposit(signer: ccc.Signer, amount: bigint) {
  if (amount < daoOccupiedCapacity().shannons) throw new Error("Minimum DAO deposit is 102 CKB (occupied capacity)");
  const client = signer.client;
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const lock = (await signer.getRecommendedAddressObj()).script;
  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: { codeHash: dao.codeHash, hashType: dao.hashType, args: "0x" }, capacity: amount }],
    outputsData: [DEPOSIT_DATA],
  });
  await tx.addCellDepInfos(client, dao.cellDeps);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);
  return tx;
}

export async function buildWithdrawPrepare(signer: ccc.Signer, p: DaoPosition) {
  if (p.state !== "DEPOSITED") throw new Error("Only deposited cells can start withdrawal");
  const dao = await signer.client.getKnownScript(ccc.KnownScript.NervosDao);
  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: p.cell.outPoint }],
    outputs: [p.cell.cellOutput],
    outputsData: [encodeWithdrawData(BigInt(p.depositHeader.number))],
    headerDeps: [p.depositHeader.hash],
  });
  await tx.addCellDepInfos(signer.client, dao.cellDeps);
  await tx.completeFeeBy(signer);
  return tx;
}

export async function buildClaim(signer: ccc.Signer, p: DaoPosition) {
  if (p.state !== "WITHDRAWING" || !p.withdrawHeader || p.claimSince === undefined) throw new Error("Not a withdrawing cell");
  if (!p.mature) throw new Error(`Not mature: ${p.remainingEpochs?.toFixed(3)} epochs remaining (PENDING_MATURITY)`);
  const dao = await signer.client.getKnownScript(ccc.KnownScript.NervosDao);
  const lock = (await signer.getRecommendedAddressObj()).script;
  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: p.cell.outPoint, since: p.claimSince }],
    headerDeps: [p.depositHeader.hash, p.withdrawHeader.hash],
  });
  tx.setWitnessArgsAt(0, ccc.WitnessArgs.from({ inputType: ccc.numLeToBytes(0n, 8) }));
  await tx.addCellDepInfos(signer.client, dao.cellDeps);
  await tx.completeFeeChangeToLock(signer, lock);
  return tx;
}
