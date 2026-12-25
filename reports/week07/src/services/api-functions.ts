// The four paid APIs. All of them are pure functions of their input: the same input gives
// the same output, so running one again after a crash cannot do any harm.

import { createHash } from "node:crypto";
import { z } from "zod";

const MAX_TEXT = 20_000;

export const TextInput = z.strictObject({ text: z.string().min(1, "text must not be empty").max(MAX_TEXT) });

export function textStats({ text }: z.infer<typeof TextInput>) {
  const words = text.match(/\S+/g) ?? [];
  return {
    words: words.length,
    // Code points, so an emoji or a Vietnamese letter counts once
    characters: [...text].length,
    charactersNoSpaces: [...text.replace(/\s/g, "")].length,
    lines: text.split(/\r\n|\r|\n/).length,
  };
}

export const JsonInput = z.strictObject({
  json: z.string().min(1, "json must not be empty").max(MAX_TEXT),
  indent: z.number().int().min(0).max(8).default(2),
});

/** Invalid JSON is a normal answer of this API ("valid": false), not a failed request. */
export function jsonFormat({ json, indent }: z.infer<typeof JsonInput>) {
  try {
    const formatted = JSON.stringify(JSON.parse(json), null, indent);
    return { valid: true as const, formatted, bytes: Buffer.byteLength(formatted) };
  } catch (error) {
    return { valid: false as const, error: (error as Error).message };
  }
}

export const HashInput = z.strictObject({ data: z.string().max(MAX_TEXT) });

export function sha256({ data }: z.infer<typeof HashInput>) {
  return { algorithm: "sha256" as const, hash: createHash("sha256").update(data, "utf8").digest("hex"), bytes: Buffer.byteLength(data) };
}

// Every unit as (factor, offset) to its base unit: base = value * factor + offset
const UNITS = {
  length: { m: [1, 0], km: [1000, 0], cm: [0.01, 0], mm: [0.001, 0], mi: [1609.344, 0], ft: [0.3048, 0], in: [0.0254, 0] },
  mass: { kg: [1, 0], g: [0.001, 0], lb: [0.45359237, 0], oz: [0.028349523125, 0] },
  temperature: { K: [1, 0], C: [1, 273.15], F: [5 / 9, 459.67 * (5 / 9)] },
  data: { B: [1, 0], KB: [1e3, 0], MB: [1e6, 0], GB: [1e9, 0], KiB: [1024, 0], MiB: [1024 ** 2, 0], GiB: [1024 ** 3, 0] },
} as const satisfies Record<string, Record<string, readonly [number, number]>>;

const unitTable = new Map<string, { category: string; factor: number; offset: number }>(
  Object.entries(UNITS).flatMap(([category, units]) =>
    Object.entries(units).map(([unit, [factor, offset]]) => [unit, { category, factor, offset }] as const),
  ),
);
export const UNIT_GROUPS = Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [k, Object.keys(v)]));

const unit = z.string().refine((u) => unitTable.has(u), { error: `unit must be one of: ${[...unitTable.keys()].join(", ")}` });
export const ConvertInput = z.strictObject({ value: z.number(), from: unit, to: unit }).superRefine((input, ctx) => {
  const from = unitTable.get(input.from);
  const to = unitTable.get(input.to);
  if (!from || !to) return;
  if (from.category !== to.category) {
    ctx.addIssue({ code: "custom", path: ["to"], message: `cannot convert ${from.category} to ${to.category}` });
  } else if (from.category === "temperature" && input.value * from.factor + from.offset < -1e-9) {
    ctx.addIssue({ code: "custom", path: ["value"], message: "temperature is below absolute zero" });
  }
});

export function convert({ value, from, to }: z.infer<typeof ConvertInput>) {
  const a = unitTable.get(from)!;
  const b = unitTable.get(to)!;
  const raw = (value * a.factor + a.offset - b.offset) / b.factor;
  // 12 significant digits hides binary rounding noise such as 211.99999999999997
  return { value, from, to, category: a.category, result: Number(raw.toPrecision(12)) };
}
