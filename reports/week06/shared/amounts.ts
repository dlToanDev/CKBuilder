// CKB amounts are integers of shannons (1 CKB = 10^8 shannons). Fiber's RPC sends
// u64/u128 values as 0x-prefixed hex strings, so everything here works on BigInt and
// never goes through floating point.

export const SHANNONS_PER_CKB = 100_000_000n;

export function toHex(value: bigint): string {
  if (value < 0n) throw new Error(`Cannot encode negative amount: ${value}`);
  return `0x${value.toString(16)}`;
}

export function fromHex(hex: string | null | undefined): bigint {
  if (hex === null || hex === undefined) return 0n;
  if (!/^0x[0-9a-fA-F]+$/.test(hex)) throw new Error(`Not a hex number: ${hex}`);
  return BigInt(hex);
}

/** Parses a decimal CKB string such as "10" or "0.5" into shannons. */
export function ckbToShannons(input: string): bigint {
  const text = input.trim();
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(text);
  if (!match) {
    throw new Error(`Invalid CKB amount "${input}": use a positive number with at most 8 decimals`);
  }
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(8, "0"));
  return whole * SHANNONS_PER_CKB + fraction;
}

/** Formats shannons as a CKB string, e.g. 1001000000n -> "10.01". */
export function shannonsToCkb(shannons: bigint): string {
  const sign = shannons < 0n ? "-" : "";
  const abs = shannons < 0n ? -shannons : shannons;
  const whole = abs / SHANNONS_PER_CKB;
  const fraction = (abs % SHANNONS_PER_CKB).toString().padStart(8, "0").replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function formatCkb(shannons: bigint): string {
  return `${shannonsToCkb(shannons)} CKB`;
}

/** Same as formatCkb but always shows the sign, for balance deltas. */
export function formatDelta(shannons: bigint): string {
  return `${shannons > 0n ? "+" : ""}${shannonsToCkb(shannons)} CKB`;
}
