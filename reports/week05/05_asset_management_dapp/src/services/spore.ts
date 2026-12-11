import { ccc } from "@ckb-ccc/core";
import { createSpore, findSpores, meltSpore, transferSpore } from "@ckb-ccc/spore";
import { unpackToRawSporeData } from "@ckb-ccc/spore/advanced";
import { SCRIPTS } from "./client";

export type SporeItem = {
  id: ccc.Hex;
  cell: ccc.Cell;
  contentType: string;
  contentBytes: Uint8Array;
  clusterId?: ccc.Hex;
  capacity: bigint;
};

export type SafeContent =
  | { kind: "text"; text: string; truncated: boolean }
  | { kind: "image"; dataUrl: string }
  | { kind: "binary"; size: number; reason: string };

const MAX_TEXT = 4000;
const SAFE_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * Untrusted on-chain content -> something safe to render.
 * - text/* and JSON: decoded as text, control characters stripped; React
 *   renders it as a text node (never as HTML), so <script> stays inert text.
 * - raster images: data URL in <img> (no script execution possible).
 * - everything else (incl. SVG, HTML as markup): not rendered.
 */
export function toSafeContent(contentType: string, bytes: Uint8Array): SafeContent {
  const mime = contentType.split(";")[0].trim().toLowerCase();
  if (mime.startsWith("text/") || mime === "application/json") {
    const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    // eslint-disable-next-line no-control-regex
    const clean = decoded.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "�");
    return { kind: "text", text: clean.slice(0, MAX_TEXT), truncated: clean.length > MAX_TEXT };
  }
  if (SAFE_IMAGES.has(mime) && bytes.length <= 512 * 1024) {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { kind: "image", dataUrl: `data:${mime};base64,${btoa(binary)}` };
  }
  return { kind: "binary", size: bytes.length, reason: mime === "image/svg+xml" ? "SVG not rendered (may contain script)" : `${mime} not rendered` };
}

export async function listSpores(client: ccc.Client, lock: ccc.Script): Promise<SporeItem[]> {
  const out: SporeItem[] = [];
  for await (const s of findSpores({ client, lock, scriptInfos: [SCRIPTS.spore()] })) {
    out.push({
      id: s.cell.cellOutput.type!.args,
      cell: s.cell,
      contentType: s.sporeData.contentType,
      contentBytes: ccc.bytesFrom(s.sporeData.content),
      clusterId: s.sporeData.clusterId ? ccc.hexFrom(s.sporeData.clusterId) : undefined,
      capacity: s.cell.cellOutput.capacity,
    });
  }
  return out;
}

export function decodeSporeCellData(data: ccc.HexLike) {
  const raw = unpackToRawSporeData(data);
  return { contentType: raw.contentType, content: ccc.bytesFrom(raw.content), clusterId: raw.clusterId ? ccc.hexFrom(raw.clusterId) : undefined };
}

export function validateSporeInput(contentType: string, content: string) {
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(contentType.trim())) throw new Error("Invalid MIME type");
  if (!contentType.trim().toLowerCase().startsWith("text/")) throw new Error("This form mints text/* content only");
  if (content.length === 0) throw new Error("Content is empty (contract error 66 EmptyContent)");
  if (new TextEncoder().encode(content).length > 2048) throw new Error("Keep content under 2 KB to limit capacity");
}

/** Public Spore (no Cluster). Returns the unsigned tx and the new Spore ID. */
export async function buildMintSpore(signer: ccc.Signer, contentType: string, content: string) {
  validateSporeInput(contentType, content);
  const { tx, id } = await createSpore({
    signer,
    data: { contentType: contentType.trim(), content: ccc.bytesFrom(content, "utf8") },
    scriptInfo: SCRIPTS.spore(),
  });
  await tx.completeFeeBy(signer);
  return { tx, id };
}

export async function buildTransferSpore(signer: ccc.Signer, id: ccc.HexLike, to: ccc.Script) {
  const { tx } = await transferSpore({ signer, id, to, scripts: [SCRIPTS.spore()] });
  await tx.completeFeeBy(signer);
  return tx;
}

export async function buildMeltSpore(signer: ccc.Signer, id: ccc.HexLike) {
  const { tx } = await meltSpore({ signer, id, scripts: [SCRIPTS.spore()] });
  await tx.completeFeeBy(signer);
  return tx;
}
