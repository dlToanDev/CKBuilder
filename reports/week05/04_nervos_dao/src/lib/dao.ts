import { ccc } from "@ckb-ccc/core";

/** Dedicated OffCKB Devnet account for this lesson (unused by other lessons). */
export const ACCOUNTS = { depositor: 7, attacker: 8 } as const;

/** Preferred deposit; capped at 1% of plain CKB so the account stays liquid. */
export const PREFERRED_DEPOSIT = ccc.fixedPointFrom(10_000);

export const LOCK_PERIOD_EPOCHS = 180n;
const AR_SCALE = 10n ** 16n;

const DATA = "data";
export const FILES = {
  setupLog: `${DATA}/logs/01-setup.json`,
  deposit: `${DATA}/deposit-record.json`,
  fixture: `${DATA}/fixture-deposit-record.json`,
  /** Step 05 phase-2 security fixture: separate deposit taken through phase 1, never claimed */
  securityDeposit: `${DATA}/security-fixture-deposit-record.json`,
  securityWithdraw: `${DATA}/security-fixture-withdraw-record.json`,
  depositLog: `${DATA}/logs/02-deposit.json`,
  withdraw: `${DATA}/withdraw-record.json`,
  withdrawLog: `${DATA}/logs/03-withdraw-prepare.json`,
  claim: `${DATA}/claim-record.json`,
  claimLog: `${DATA}/logs/04-withdraw-final.json`,
  finalLog: `${DATA}/logs/05-final.json`,
};

// ---------- header `dao` field ----------

/** RFC 0023: dao = C_i | AR_i | S_i | U_i, each u64 little-endian. */
export function decodeDaoField(dao: ccc.HexLike) {
  const bytes = ccc.bytesFrom(dao);
  if (bytes.length !== 32) throw new Error(`dao field must be 32 bytes, got ${bytes.length}`);
  const u64 = (i: number) => ccc.numLeFromBytes(bytes.slice(i * 8, i * 8 + 8));
  return { c: u64(0), ar: u64(1), s: u64(2), u: u64(3) };
}

export function encodeDaoField(v: { c: bigint; ar: bigint; s: bigint; u: bigint }): ccc.Hex {
  return ccc.hexFrom(ccc.bytesConcat(...[v.c, v.ar, v.s, v.u].map(n => ccc.numLeToBytes(n, 8))));
}

/** AR as a decimal string (AR is stored multiplied by 10^16). */
export function formatAr(ar: bigint) {
  const whole = ar / AR_SCALE;
  const frac = (ar % AR_SCALE).toString().padStart(16, "0");
  return `${whole}.${frac}`;
}

// ---------- DAO cell data ----------

/** Deposit cell data: 8 zero bytes. */
export const DEPOSIT_DATA: ccc.Hex = "0x0000000000000000";

/** Withdrawing cell data: deposit block number, u64 little-endian. */
export function encodeWithdrawData(depositBlockNumber: bigint): ccc.Hex {
  if (depositBlockNumber <= 0n || depositBlockNumber >= 1n << 64n) throw new Error("Invalid block number");
  return ccc.hexFrom(ccc.numLeToBytes(depositBlockNumber, 8));
}

export function decodeDaoData(data: ccc.HexLike): { kind: "deposit" } | { kind: "withdrawing"; depositBlockNumber: bigint } {
  const bytes = ccc.bytesFrom(data);
  if (bytes.length !== 8) throw new Error(`DAO cell data must be 8 bytes, got ${bytes.length}`);
  const n = ccc.numLeFromBytes(bytes);
  return n === 0n ? { kind: "deposit" } : { kind: "withdrawing", depositBlockNumber: n };
}

// ---------- capacity & compensation ----------

/** Occupied bytes of a DAO cell with a secp256k1 lock: 8 + 53 + 33 + 8 = 102. */
export function daoOccupiedCapacity(lockArgsBytes = 20) {
  const bytes = 8 + (32 + 1 + lockArgsBytes) + (32 + 1 + 0) + 8;
  return { bytes, shannons: BigInt(bytes) * 100_000_000n };
}

/**
 * RFC 0023 maximum withdraw, integer arithmetic (floor division):
 *   (c_t - c_o) * AR_n / AR_m + c_o
 */
export function maximumWithdraw(total: bigint, occupied: bigint, arDeposit: bigint, arWithdraw: bigint) {
  if (occupied > total) throw new Error("Occupied capacity exceeds total capacity");
  if (arDeposit <= 0n || arWithdraw < arDeposit) throw new Error("Invalid accumulated rates");
  const counted = total - occupied;
  const max = (counted * arWithdraw) / arDeposit + occupied;
  return { max, compensation: max - total, counted };
}

// ---------- epochs & since ----------

export type EpochParts = { number: bigint; index: bigint; length: bigint };

export function epochFromHeader(epochNum: ccc.NumLike): EpochParts {
  const n = ccc.numFrom(epochNum);
  return { number: n & 0xffffffn, index: (n >> 24n) & 0xffffn, length: (n >> 40n) & 0xffffn };
}

export function epochToString(e: EpochParts) {
  return `${e.number} ${e.index}/${e.length}`;
}

/** Fractional epoch for display and comparisons. */
export function epochValue(e: EpochParts) {
  return Number(e.number) + (e.length === 0n ? 0 : Number(e.index) / Number(e.length));
}

/**
 * Minimal since epoch, ported from ckb-system-scripts c/dao.c
 * (calculate_dao_input_capacity): deposit epoch + deposited epochs rounded up
 * to a multiple of 180, keeping the deposit's index/length.
 */
export function minimalSinceEpoch(deposit: EpochParts, withdraw: EpochParts): EpochParts {
  let deposited = withdraw.number - deposit.number;
  const withdrawFraction = withdraw.index * deposit.length;
  const depositFraction = deposit.index * withdraw.length;
  if (withdrawFraction > depositFraction) deposited++;
  const lockEpochs = ((deposited + LOCK_PERIOD_EPOCHS - 1n) / LOCK_PERIOD_EPOCHS) * LOCK_PERIOD_EPOCHS;
  // dao.c returns ERROR_INVALID_WITHDRAW_BLOCK here (withdraw not after deposit)
  if (lockEpochs < LOCK_PERIOD_EPOCHS) throw new Error("Withdraw block is not after the deposit block");
  return { number: deposit.number + lockEpochs, index: deposit.index, length: deposit.length };
}

/** Absolute-epoch since: flag 0x20 in the top byte, epoch packed below. */
export function absoluteEpochSince(e: EpochParts): bigint {
  return (0x20n << 56n) | (e.length << 40n) | (e.index << 24n) | e.number;
}

/** True when `current` is at or after `target` (fraction-aware). */
export function epochReached(current: EpochParts, target: EpochParts) {
  if (current.number !== target.number) return current.number > target.number;
  return current.index * target.length >= target.index * current.length;
}
