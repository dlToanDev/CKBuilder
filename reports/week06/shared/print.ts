// Tiny console helpers so each demo fits in one terminal screenshot.

const WIDTH = 78;

export function title(text: string) {
  console.log("=".repeat(WIDTH));
  console.log(text);
  console.log("=".repeat(WIDTH));
}

export function section(text: string) {
  console.log(`\n-- ${text} ${"-".repeat(Math.max(0, WIDTH - text.length - 4))}`);
}

export function field(label: string, value: string | number | bigint | boolean) {
  console.log(`  ${label.padEnd(26)} ${value}`);
}

export function table(headers: string[], rows: string[][]) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => "  " + cells.map((c, i) => c.padEnd(widths[i])).join("  ");
  console.log(line(headers));
  console.log(line(widths.map((w) => "-".repeat(w))));
  rows.forEach((r) => console.log(line(r)));
}

export function check(ok: boolean, label: string) {
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${label}`);
  return ok;
}
