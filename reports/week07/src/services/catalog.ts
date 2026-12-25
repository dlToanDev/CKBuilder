import type { z } from "zod";
import { ckbToShannons, shannonsToCkb } from "../fiber/week06.js";
import { API_IDS, type ApiId } from "../types/domain.js";
import { convert, ConvertInput, HashInput, jsonFormat, JsonInput, sha256, textStats, TextInput } from "./api-functions.js";

interface ApiDefinition {
  id: ApiId;
  name: string;
  description: string;
  category: "Text" | "Data" | "Security";
  path: string;
  schema: z.ZodType;
  run: (input: never) => unknown;
  sample: Record<string, unknown>;
}

const DEFINITIONS: Record<ApiId, ApiDefinition> = {
  "text-analytics": {
    id: "text-analytics",
    name: "Text Analytics",
    description: "Count words, characters and lines in a text.",
    category: "Text",
    path: "/api/v1/text-stats",
    schema: TextInput,
    run: textStats,
    sample: { text: "Pay per request.\nBuild without subscriptions." },
  },
  "json-formatter": {
    id: "json-formatter",
    name: "JSON Formatter",
    description: "Validate a JSON document and return it with clean indentation.",
    category: "Data",
    path: "/api/v1/json-format",
    schema: JsonInput,
    run: jsonFormat,
    sample: { json: '{"network":"devnet","hops":["toan1","toan2","toan3"]}', indent: 2 },
  },
  "sha256-hash": {
    id: "sha256-hash",
    name: "SHA-256 Hash",
    description: "Generate the SHA-256 digest of a UTF-8 string.",
    category: "Security",
    path: "/api/v1/hash",
    schema: HashInput,
    run: sha256,
    sample: { data: "Nervos CKB" },
  },
  "unit-converter": {
    id: "unit-converter",
    name: "Unit Converter",
    description: "Convert length, mass, temperature and data size units.",
    category: "Data",
    path: "/api/v1/convert",
    schema: ConvertInput,
    run: convert,
    sample: { value: 26.2, from: "mi", to: "km" },
  },
};

const MAX_PRICE = ckbToShannons("10");

/** Parses a configured price. Zero is refused: a free API would skip the payment check. */
export function parsePrice(apiId: string, priceCkb: string): bigint {
  let shannons: bigint;
  try {
    shannons = ckbToShannons(priceCkb);
  } catch (error) {
    throw new Error(`Price of ${apiId}: ${(error as Error).message}`, { cause: error });
  }
  if (shannons <= 0n) throw new Error(`Price of ${apiId} must be greater than 0`);
  if (shannons > MAX_PRICE) throw new Error(`Price of ${apiId} is above the 10 CKB limit of this demo`);
  return shannons;
}

export type CatalogApi = ApiDefinition & { price: bigint };

export class Catalog {
  private readonly apis: Map<ApiId, CatalogApi>;

  constructor(prices: Record<ApiId, string>) {
    this.apis = new Map(API_IDS.map((id) => [id, { ...DEFINITIONS[id], price: parsePrice(id, prices[id]) }]));
  }

  list(): CatalogApi[] {
    return [...this.apis.values()];
  }

  get(id: ApiId): CatalogApi {
    return this.apis.get(id)!;
  }

  /** What GET /api/catalog returns. */
  publicView() {
    return this.list().map(({ id, name, description, category, path, price, sample }) => ({
      id,
      name,
      description,
      category,
      method: "POST" as const,
      path,
      priceCkb: shannonsToCkb(price),
      priceShannons: price.toString(),
      sample,
    }));
  }
}
