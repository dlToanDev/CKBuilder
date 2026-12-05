import { BuilderProfile } from "./schema";

export function validateProfile(data: Uint8Array) {
    const binary = Buffer.from(data);

    if (binary.length < 20) {
        throw new Error("Invalid header length");
    }

    const totalSize = binary.readUInt32LE(0);

    if (totalSize !== binary.length) {
        throw new Error("Invalid total size");
    }

    const idOffset = binary.readUInt32LE(4);
    const scoreOffset = binary.readUInt32LE(8);
    const nameOffset = binary.readUInt32LE(12);
    const activeOffset = binary.readUInt32LE(16);

    if (
        idOffset !== 20 ||
        scoreOffset !== idOffset + 4 ||
        nameOffset !== scoreOffset + 8 ||
        activeOffset < nameOffset + 4 ||
        activeOffset !== totalSize - 1
    ) {
        throw new Error("Invalid field offsets");
    }

    const nameLength = binary.readUInt32LE(nameOffset);

    if (nameOffset + 4 + nameLength !== activeOffset) {
        throw new Error("Invalid name length");
    }

    const decoded = BuilderProfile.decode(binary);

    if (
        BigInt(decoded.active) !== 0n &&
        BigInt(decoded.active) !== 1n
    ) {
        throw new Error("Invalid active value");
    }

    return decoded;
}
