import { ccc } from "@ckb-ccc/core";
import {
  packRawClusterData,
  packRawSporeData,
  unpackToRawClusterData,
  unpackToRawSporeData,
} from "@ckb-ccc/spore/advanced";

/** Dedicated OffCKB Devnet accounts for this lesson. */
export const ACCOUNTS = {
  owner: 5, // mints both Spores and owns the Cluster
  recipient: 6, // receives and melts the lifecycle test Spore
} as const;

export const CLUSTER = {
  name: "CKBuilder Week 05 Passes",
  description: "Spore Protocol lifecycle practice collection on local OffCKB Devnet",
};

export type AssetKey = "genesis" | "lifecycle";

export const ASSETS: Record<AssetKey, { label: string; contentType: string; content: string; role: string }> = {
  genesis: {
    label: "CKBuilder Genesis Pass",
    contentType: "text/plain",
    content: "CKBuilder Genesis Pass | Week 05 | preserved for Lesson 05 dApp",
    role: "Preserved: stays live with the owner for the Lesson 05 dApp",
  },
  lifecycle: {
    label: "CKBuilder Lifecycle Test Pass",
    contentType: "text/plain",
    content: "CKBuilder Lifecycle Test Pass | Week 05 | transfer then melt",
    role: "Lifecycle: transferred to the recipient, then melted",
  },
};

const DATA = "data";
export const FILES = {
  setup: `${DATA}/logs/01-setup.json`,
  cluster: `${DATA}/cluster-record.json`,
  mint: (key: AssetKey) => `${DATA}/spore-${key}-record.json`,
  mintLog: `${DATA}/logs/02-mint.json`,
  transfer: `${DATA}/transfer-record.json`,
  transferLog: `${DATA}/logs/03-transfer.json`,
  melt: `${DATA}/melt-record.json`,
  meltLog: `${DATA}/logs/04-melt.json`,
  final: `${DATA}/logs/05-final.json`,
};

// ---------- Molecule encoding ----------

/**
 * SporeData (spore-contract, schemas/spore.mol):
 *   table SporeData { content_type: Bytes, content: Bytes, cluster_id: BytesOpt }
 * A molecule table is: total_size u32 LE | field offsets u32 LE | fields.
 */
export function encodeSporeData(input: {
  contentType: string;
  content: string | Uint8Array;
  clusterId?: ccc.HexLike;
}): ccc.Hex {
  if (!isValidContentType(input.contentType)) {
    throw new Error(`Invalid MIME content type: ${input.contentType}`);
  }
  if (input.clusterId !== undefined && ccc.bytesFrom(input.clusterId).length !== 32) {
    throw new Error("Cluster ID must be 32 bytes");
  }
  const content = typeof input.content === "string" ? ccc.bytesFrom(input.content, "utf8") : input.content;
  return ccc.hexFrom(
    packRawSporeData({ contentType: input.contentType, content, clusterId: input.clusterId })
  );
}

export type DecodedSpore = {
  contentType: string;
  content: string;
  contentBytes: number;
  clusterId?: ccc.Hex;
};

/** Strict decoder: rejects malformed molecule and anything the SDK would tolerate silently. */
export function decodeSporeData(data: ccc.HexLike): DecodedSpore {
  const bytes = ccc.bytesFrom(data);
  assertMoleculeTable(bytes, 3, "SporeData");
  const raw = unpackToRawSporeData(bytes);
  const contentBytes = ccc.bytesFrom(raw.content);
  return {
    contentType: raw.contentType,
    content: ccc.bytesTo(contentBytes, "utf8"),
    contentBytes: contentBytes.length,
    clusterId: raw.clusterId ? ccc.hexFrom(raw.clusterId) : undefined,
  };
}

export function encodeClusterData(data = CLUSTER): ccc.Hex {
  return ccc.hexFrom(packRawClusterData(data));
}

export function decodeClusterData(data: ccc.HexLike) {
  const bytes = ccc.bytesFrom(data);
  assertMoleculeTable(bytes, undefined, "ClusterData");
  return unpackToRawClusterData(bytes);
}

/** Structural molecule table checks: header size, offsets ordering and bounds. */
export function assertMoleculeTable(bytes: Uint8Array, fieldCount: number | undefined, name: string) {
  if (bytes.length < 4) throw new Error(`${name}: shorter than the 4-byte header`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(0, true);
  if (total !== bytes.length) throw new Error(`${name}: total size ${total} != actual ${bytes.length}`);
  if (bytes.length < 8) throw new Error(`${name}: missing field offsets`);

  const firstOffset = view.getUint32(4, true);
  if (firstOffset % 4 !== 0 || firstOffset < 8 || firstOffset > total) {
    throw new Error(`${name}: invalid first offset ${firstOffset}`);
  }
  const count = firstOffset / 4 - 1;
  if (fieldCount !== undefined && count !== fieldCount) {
    throw new Error(`${name}: expected ${fieldCount} fields, found ${count}`);
  }
  let previous = firstOffset;
  for (let i = 1; i < count; i++) {
    const offset = view.getUint32(4 + i * 4, true);
    if (offset < previous || offset > total) throw new Error(`${name}: field ${i} offset out of order`);
    previous = offset;
  }
}

export function isValidContentType(value: string): boolean {
  // type/subtype with optional ;parameters, per RFC 2045 token rules (simplified)
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(\s*;\s*[a-z0-9!#$&^_.+-]+=[^;\s]+)*$/i.test(value);
}

// ---------- Capacity ----------

/**
 * Minimum occupied capacity of a cell, in shannons:
 * 8 (capacity) + lock (32 code hash + 1 hash type + args) +
 * type (32 + 1 + args) + data length; 1 byte = 1 CKB = 10^8 shannons.
 */
export function occupiedCapacity(lockArgsBytes: number, typeArgsBytes: number | undefined, dataBytes: number) {
  const lock = 32 + 1 + lockArgsBytes;
  const type = typeArgsBytes === undefined ? 0 : 32 + 1 + typeArgsBytes;
  const bytes = 8 + lock + type + dataBytes;
  return { bytes, shannons: BigInt(bytes) * 100_000_000n };
}

export function sporeOccupiedCapacity(dataHex: ccc.HexLike, lockArgsBytes = 20) {
  // Spore type args are the 32-byte Spore ID
  return occupiedCapacity(lockArgsBytes, 32, ccc.bytesFrom(dataHex).length);
}
