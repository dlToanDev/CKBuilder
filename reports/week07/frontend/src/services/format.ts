export const API_NAMES: Record<string, string> = {
  "text-analytics": "Text Analytics",
  "json-formatter": "JSON Formatter",
  "sha256-hash": "SHA-256 Hash",
  "unit-converter": "Unit Converter",
};

export const shortHash = (hash: string, head = 8, tail = 6) =>
  hash.length <= head + tail + 1 ? hash : `${hash.slice(0, head)}…${hash.slice(-tail)}`;

export const formatMs = (ms: number | null | undefined) =>
  ms == null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;

const dateTime = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const formatTime = (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "—");

const SHANNONS = 100_000_000n;
/** Two decimals are enough for channel balances; exact amounts come from the API as text. */
export function formatBalance(shannons: string): string {
  const hundredths = BigInt(shannons) / (SHANNONS / 100n);
  return `${(hundredths / 100n).toLocaleString("en-US")}.${(hundredths % 100n).toString().padStart(2, "0")} CKB`;
}

export function statusLabel(status: string): string {
  const text = status.toLowerCase().replaceAll("_", " ");
  return text[0].toUpperCase() + text.slice(1);
}
