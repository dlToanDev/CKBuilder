import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

/** ckb-system-scripts c/dao.c (genesis Nervos DAO type script) */
export const DAO_ERRORS: Record<number, string> = {
  [-1]: "ERROR_UNKNOWN",
  [-2]: "ERROR_WRONG_NUMBER_OF_ARGUMENTS",
  [-4]: "ERROR_SYSCALL",
  [-10]: "ERROR_BUFFER_NOT_ENOUGH",
  [-11]: "ERROR_ENCODING",
  [-12]: "ERROR_WITNESS_TOO_LONG",
  [-13]: "ERROR_OVERFLOW",
  [-14]: "ERROR_INVALID_WITHDRAW_BLOCK",
  [-15]: "ERROR_INCORRECT_CAPACITY",
  [-16]: "ERROR_INCORRECT_EPOCH",
  [-17]: "ERROR_INCORRECT_SINCE",
  [-19]: "ERROR_NEWLY_CREATED_CELL",
  [-20]: "ERROR_INVALID_WITHDRAWING_CELL",
  [-21]: "ERROR_SCRIPT_TOO_LONG",
};

/** secp256k1_blake160_sighash_all (ckb-system-scripts) */
export const LOCK_ERRORS: Record<number, string> = {
  [-31]: "ERROR_PUBKEY_BLAKE160_HASH (signer is not the owner)",
};

export type DryRun =
  | { accepted: true; cycles: bigint }
  | {
      accepted: false;
      kind: "script" | "resolve" | "other";
      source?: string;
      sourceIndex?: bigint;
      errorCode?: number;
      scriptCodeHash?: string;
      message: string;
    };

/**
 * Runs the node's script verification on a signed transaction via
 * estimate_cycles. Nothing is broadcast.
 */
export async function dryRun(client: ccc.Client, tx: ccc.TransactionLike): Promise<DryRun> {
  try {
    const cycles = await client.estimateCycles(tx);
    return { accepted: true, cycles };
  } catch (error) {
    const e = error as {
      message?: string;
      code?: number;
      source?: string;
      sourceIndex?: bigint;
      errorCode?: number;
      scriptCodeHash?: string;
    };
    const message = String(e.message ?? error);
    // Node message: source: Outputs[0].Type, cause: ValidationFailure: see error
    // code 62 on page .../by-data-hash/<hash>.html#62
    const m = message.match(
      /source: (Inputs|Outputs)\[(\d+)\]\.(Lock|Type), cause: ValidationFailure: see error code (-?\d+) on page \S*by-(?:data|type)-hash\/([0-9a-f]{64})/
    );
    if (m) {
      return {
        accepted: false,
        kind: "script",
        source: `${m[1]}[${m[2]}].${m[3]}`,
        sourceIndex: BigInt(m[2]),
        errorCode: Number(m[4]),
        scriptCodeHash: "0x" + m[5],
        message,
      };
    }
    if (e.source !== undefined && e.errorCode !== undefined) {
      return {
        accepted: false,
        kind: "script",
        source: e.source,
        sourceIndex: e.sourceIndex,
        errorCode: Number(e.errorCode),
        scriptCodeHash: e.scriptCodeHash,
        message,
      };
    }
    if (/TransactionFailedToResolve|-301|Dead|Unknown\(OutPoint|OutPoint/.test(message)) {
      return { accepted: false, kind: "resolve", message };
    }
    return { accepted: false, kind: "other", message };
  }
}

export function describe(result: DryRun): string {
  if (result.accepted) return `accepted, ${result.cycles} cycles`;
  if (result.kind === "script") {
    const code = result.errorCode ?? -999;
    const name = /Lock/.test(result.source ?? "") ? LOCK_ERRORS[code]?.split(" ")[0] : DAO_ERRORS[code];
    return `${result.source} code ${code}${name ? " " + name : ""}`;
  }
  if (result.kind === "resolve") {
    const what = result.message.match(/(Unknown|Dead)\(OutPoint/)?.[1] ?? "unresolvable";
    return `TransactionFailedToResolve: ${what} OutPoint`;
  }
  return `rejected (${result.kind}) ${result.message.replace(/\s+/g, " ").slice(0, 70)}`;
}

/**
 * Puts a signature made with the WRONG key into the witness of `lockScript`'s
 * group: a genuine unauthorized-signature attempt, not a missing witness.
 */
export async function forgeLockSignature(
  tx: ccc.Transaction,
  client: ccc.Client,
  lockScript: ccc.Script,
  attackerKey: ccc.Hex
) {
  await tx.prepareSighashAllWitness(lockScript, 65, client);
  const info = await tx.getSignHashInfo(lockScript, client);
  if (!info) throw new Error("No inputs locked by the victim lock");
  const witness = tx.getWitnessArgsAt(info.position) ?? ccc.WitnessArgs.from({});
  witness.lock = ccc.signMessageSecp256k1(info.message, attackerKey);
  tx.setWitnessArgsAt(info.position, witness);
}

/**
 * Full transaction-pool validation (since, fee, scripts, resolution) via
 * test_tx_pool_accept: the node neither inserts nor relays the transaction.
 */
export async function poolAccept(client: ccc.Client, tx: ccc.TransactionLike): Promise<{ accepted: boolean; message: string }> {
  const { rpc } = await import("./devnet");
  try {
    await rpc("test_tx_pool_accept", [JsonRpcTransformers.transactionFrom(tx), "passthrough"]);
    return { accepted: true, message: "accepted" };
  } catch (error) {
    return { accepted: false, message: String(error instanceof Error ? error.message : error) };
  }
}
