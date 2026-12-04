export const TOKEN = {
  name: "CKBuilder Extended Token",
  symbol: "CKBE",
  standard: "xUDT",
  decimals: 8,
  initialSupply: 20000n,
  transferAmount: 5000n,
  burnAmount: 1000n,
  cellCapacity: 200n,
  network: "ckb_dev",
  flags: 0,
};

export const BASE_UNIT = 10n ** BigInt(TOKEN.decimals);
export const MAX_U128 = (1n << 128n) - 1n;

export function encodeAmount(amount: bigint): Buffer {
  if (amount < 0n || amount > MAX_U128) {
    throw new Error("Invalid uint128 amount");
  }

  const buffer = Buffer.alloc(16);

  buffer.writeBigUInt64LE(
    amount & ((1n << 64n) - 1n), 0
  );

  buffer.writeBigUInt64LE(amount >> 64n, 8);

  return buffer;
}

export function decodeAmount(data: Buffer | string): bigint {
  if (typeof data === "string") {
    if (!/^0x[0-9a-fA-F]{32}$/.test(data)) {
      throw new Error("Invalid token data: expected 0x-prefixed 16-byte hex");
    }

    data = Buffer.from(data.slice(2), "hex");
  }

  if (data.length !== 16) {
    throw new Error("Invalid token data length");
  }

  return data.readBigUInt64LE(0) |
    (data.readBigUInt64LE(8) << 64n);
}

export function buildXudtArgs(ownerLockHash: string): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(ownerLockHash)) {
    throw new Error("Invalid owner lock hash");
  }

  const flags = Buffer.alloc(4);
  flags.writeUInt32LE(TOKEN.flags);

  return ownerLockHash + flags.toString("hex");
}
