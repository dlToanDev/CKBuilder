import { ccc } from "@ckb-ccc/core";
import { SCRIPTS } from "./client";

export type CellKind = "plain" | "sudt" | "xudt" | "spore" | "cluster" | "dao-deposit" | "dao-withdrawing" | "other";

export type ClassifiedCell = {
  cell: ccc.Cell;
  kind: CellKind;
  capacity: bigint;
  occupied: bigint;
};

export type AccountSummary = {
  lock: ccc.Script;
  cells: ClassifiedCell[];
  total: bigint;
  /** Capacity of plain cells (no type, empty data): what CCC may spend for fees/transfers. */
  spendable: bigint;
  /** Capacity held inside asset cells (tokens, Spores, DAO, other typed/data cells). */
  inAssets: bigint;
  /** Sum of occupied (minimum) capacity of every live cell. */
  occupied: bigint;
  counts: Record<CellKind, number>;
};

/** Occupied bytes: 8 (capacity) + lock + type (32 code hash + 1 hash type + args) + data. */
export function occupiedBytes(cell: ccc.Cell): number {
  const script = (s?: ccc.Script) => (s ? 33 + ccc.bytesFrom(s.args).length : 0);
  return 8 + script(cell.cellOutput.lock) + script(cell.cellOutput.type) + ccc.bytesFrom(cell.outputData).length;
}

export function classify(cell: ccc.Cell, daoCodeHash: ccc.Hex): CellKind {
  const type = cell.cellOutput.type;
  if (!type) return cell.outputData === "0x" ? "plain" : "other";
  const is = (info: ccc.ScriptInfoLike) => type.codeHash === ccc.hexFrom(info.codeHash) && type.hashType === ccc.hashTypeFrom(info.hashType);
  if (is(SCRIPTS.sudt())) return "sudt";
  if (is(SCRIPTS.xudt())) return "xudt";
  if (is(SCRIPTS.spore())) return "spore";
  if (is(SCRIPTS.cluster())) return "cluster";
  if (type.codeHash === daoCodeHash && type.hashType === "type") {
    return ccc.numLeFromBytes(ccc.bytesFrom(cell.outputData)) === 0n ? "dao-deposit" : "dao-withdrawing";
  }
  return "other";
}

export async function loadAccount(client: ccc.Client, lock: ccc.Script, limit = 400): Promise<AccountSummary> {
  const dao = await client.getKnownScript(ccc.KnownScript.NervosDao);
  const daoCodeHash = ccc.hexFrom(dao.codeHash);
  const cells: ClassifiedCell[] = [];
  for await (const cell of client.findCells({ script: lock, scriptType: "lock", scriptSearchMode: "exact", withData: true }, "asc", 100)) {
    cells.push({ cell, kind: classify(cell, daoCodeHash), capacity: cell.cellOutput.capacity, occupied: BigInt(occupiedBytes(cell)) * 100_000_000n });
    if (cells.length >= limit) break;
  }
  const counts = { plain: 0, sudt: 0, xudt: 0, spore: 0, cluster: 0, "dao-deposit": 0, "dao-withdrawing": 0, other: 0 } as Record<CellKind, number>;
  let total = 0n, spendable = 0n, occupied = 0n;
  for (const c of cells) {
    counts[c.kind]++;
    total += c.capacity;
    occupied += c.occupied;
    if (c.kind === "plain") spendable += c.capacity;
  }
  return { lock, cells, total, spendable, inAssets: total - spendable, occupied, counts };
}
