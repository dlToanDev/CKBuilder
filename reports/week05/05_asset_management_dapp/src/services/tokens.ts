import { ccc } from "@ckb-ccc/core";
import { SCRIPTS } from "./client";
import { decodeUdtAmount, encodeUdtAmount } from "./format";
import type { ClassifiedCell } from "./assets";

export type TokenMeta = { symbol: string; name: string; decimals: number; source: string };

/** Metadata registry keyed by the full type-script hash (code hash + hash type + args). */
export const KNOWN_TOKENS: Record<string, TokenMeta> = {
  "0x5e71235be2bfe33b13a4360660d6a0679c57251ffd6a6e78d2d95f9888de0efa": {
    symbol: "CKBA", name: "CKBuilder Advanced Token", decimals: 8, source: "Lesson 01 (sUDT)",
  },
  "0x52f1ff68376303ac8bed54067ee5f3255710feb8a7cc6437e167eafde7aa7400": {
    symbol: "CKBE", name: "CKBuilder Extended Token", decimals: 8, source: "Lesson 02 (xUDT)",
  },
  "0xd04517678412232755c04cdd05e6738864952271878f52ed51d558f812a8f3aa": {
    symbol: "DEMO", name: "CKBuilder dApp Demo Token", decimals: 8, source: "Lesson 05 (xUDT, owner #8)",
  },
};

export function registerToken(typeHash: string, meta: TokenMeta) {
  KNOWN_TOKENS[typeHash] = meta;
}

export type TokenBalance = {
  standard: "sUDT" | "xUDT";
  type: ccc.Script;
  typeHash: ccc.Hex;
  amount: bigint;
  cells: number;
  meta?: TokenMeta;
  /** xUDT args = owner lock hash (32 B) + flags (4 B); flags 0 = extensions disabled */
  xudtFlags?: string;
};

export function groupTokens(cells: ClassifiedCell[]): TokenBalance[] {
  const map = new Map<string, TokenBalance>();
  for (const c of cells) {
    if (c.kind !== "sudt" && c.kind !== "xudt") continue;
    const type = c.cell.cellOutput.type!;
    const typeHash = type.hash();
    let amount: bigint;
    try {
      amount = decodeUdtAmount(c.cell.outputData);
    } catch {
      continue; // malformed token cell: ignored, never counted
    }
    const existing = map.get(typeHash);
    if (existing) {
      existing.amount += amount;
      existing.cells++;
    } else {
      map.set(typeHash, {
        standard: c.kind === "sudt" ? "sUDT" : "xUDT",
        type,
        typeHash,
        amount,
        cells: 1,
        meta: KNOWN_TOKENS[typeHash],
        xudtFlags: c.kind === "xudt" && ccc.bytesFrom(type.args).length >= 36 ? "0x" + type.args.slice(66, 74) : undefined,
      });
    }
  }
  return [...map.values()];
}

export type TransferPreview = {
  tx: ccc.Transaction;
  token: TokenBalance;
  amount: bigint;
  change: bigint;
  recipient: ccc.Script;
  fee: bigint;
  inputsCapacity: bigint;
  outputsCapacity: bigint;
  tokenInputs: number;
};

/**
 * Builds (does not sign) a UDT transfer: token inputs are collected until
 * the amount is covered; outputs are recipient + optional token change;
 * plain CKB cells pay capacity and fee. Token amounts are conserved.
 */
export async function buildTokenTransfer(
  signer: ccc.Signer,
  token: TokenBalance,
  recipient: ccc.Script,
  amount: bigint
): Promise<TransferPreview> {
  if (amount <= 0n) throw new Error("Amount must be greater than zero");
  if (amount > token.amount) throw new Error("Amount exceeds balance");
  const client = signer.client;
  const from = (await signer.getRecommendedAddressObj()).script;
  const info = token.standard === "sUDT" ? SCRIPTS.sudt() : SCRIPTS.xudt();

  const tx = ccc.Transaction.from({});
  let collected = 0n;
  let tokenInputs = 0;
  for await (const cell of client.findCells({ script: from, scriptType: "lock", scriptSearchMode: "exact", filter: { script: token.type }, withData: true })) {
    if (!cell.cellOutput.type?.eq(token.type)) continue;
    tx.addInput(cell);
    collected += decodeUdtAmount(cell.outputData);
    tokenInputs++;
    if (collected >= amount) break;
  }
  if (collected < amount) throw new Error("Not enough token cells found");

  tx.addOutput({ lock: recipient, type: token.type }, encodeUdtAmount(amount));
  const change = collected - amount;
  if (change > 0n) tx.addOutput({ lock: from, type: token.type }, encodeUdtAmount(change));
  await tx.addCellDepInfos(client, info.cellDeps);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  let inputsCapacity = 0n;
  for (const input of tx.inputs) inputsCapacity += (await input.getCell(client)).cellOutput.capacity;
  const outputsCapacity = tx.outputs.reduce((s, o) => s + o.capacity, 0n);

  // Conservation check before anything is signed
  const tokenOut = tx.outputs.reduce((s, o, i) => (o.type?.eq(token.type) ? s + decodeUdtAmount(tx.outputsData[i]) : s), 0n);
  if (tokenOut !== collected) throw new Error("Token conservation violated");

  return {
    tx, token, amount, change, recipient,
    fee: inputsCapacity - outputsCapacity,
    inputsCapacity, outputsCapacity,
    tokenInputs,
  };
}
