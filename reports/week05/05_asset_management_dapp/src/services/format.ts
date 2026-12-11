import { ccc } from "@ckb-ccc/core";

export const MAX_U128 = (1n << 128n) - 1n;

/**
 * Strict decimal -> integer base units. No floats anywhere: "1.5" with
 * 8 decimals -> 150000000n. Rejects signs, exponents, too many decimals.
 */
export function parseUnits(input: string, decimals: number): bigint {
  const value = input.trim();
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error("Enter a positive decimal number");
  const [whole, frac = ""] = value.split(".");
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places`);
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  if (units > MAX_U128) throw new Error("Amount exceeds uint128");
  return units;
}

export function formatUnits(units: bigint, decimals: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}

export const formatCkb = (shannons: bigint) => `${formatUnits(shannons, 8)} CKB`;

export function shortHex(hex: string, head = 10, tail = 6) {
  return hex.length <= head + tail + 3 ? hex : `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

/** u128 little-endian from the first 16 bytes of UDT cell data. */
export function decodeUdtAmount(data: ccc.HexLike): bigint {
  const bytes = ccc.bytesFrom(data);
  if (bytes.length < 16) throw new Error("UDT data shorter than 16 bytes");
  return ccc.numLeFromBytes(bytes.slice(0, 16));
}

export function encodeUdtAmount(amount: bigint): ccc.Hex {
  if (amount < 0n || amount > MAX_U128) throw new Error("Invalid uint128 amount");
  return ccc.hexFrom(ccc.numLeToBytes(amount, 16));
}

/**
 * Address validation: must decode, must be a Devnet/Testnet ("ckt") address,
 * and must not be a public-network ("ckb") address.
 */
export async function parseRecipient(client: ccc.Client, input: string): Promise<ccc.Address> {
  const value = input.trim();
  if (!value) throw new Error("Recipient address is required");
  if (value.startsWith("ckb1")) throw new Error("Mainnet address rejected on Devnet");
  if (!value.startsWith("ckt1")) throw new Error("Address must start with ckt1");
  let address: ccc.Address;
  try {
    address = await ccc.Address.fromString(value, client);
  } catch {
    throw new Error("Invalid CKB address (checksum or format)");
  }
  if (address.prefix !== "ckt") throw new Error("Wrong network prefix");
  return address;
}
