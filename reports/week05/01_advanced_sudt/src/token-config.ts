export const TOKEN_CONFIG = {
    name: "CKBuilder Advanced Token",
    symbol: "CKBA",
    standard: "sUDT",
    decimals: 8,
    initialSupply: 10000n,
    network: "ckb_dev",
    cellCapacity: 200n,
};

export const TOKEN_UNIT =
    10n ** BigInt(TOKEN_CONFIG.decimals);

export const INITIAL_SUPPLY =
    TOKEN_CONFIG.initialSupply * TOKEN_UNIT;

export function encodeAmount(amount: bigint): string {
    const max = (1n << 128n) - 1n;

    if (amount < 0n || amount > max) {
        throw new Error("Invalid uint128 amount");
    }

    const buffer = Buffer.alloc(16);

    buffer.writeBigUInt64LE(
        amount & ((1n << 64n) - 1n), 0
    );

    buffer.writeBigUInt64LE(amount >> 64n, 8);

    return "0x" + buffer.toString("hex");
}

export function decodeAmount(hex: string): bigint {
    if (!/^0x[0-9a-fA-F]{32}$/.test(hex)) {
        throw new Error("Invalid sUDT data");
    }

    const buffer = Buffer.from(hex.slice(2), "hex");

    return buffer.readBigUInt64LE(0) +
        (buffer.readBigUInt64LE(8) << 64n);
}
