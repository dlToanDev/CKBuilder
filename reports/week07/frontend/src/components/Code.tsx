import type { ReactNode } from "react";
import { CopyButton } from "./ui";

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

/** Colors JSON by splitting it into text nodes, so API output is never treated as HTML. */
function highlight(json: string) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of json.matchAll(TOKEN)) {
    parts.push(json.slice(last, match.index));
    const [text, string, colon, word] = match;
    const color = string ? (colon ? "text-ink" : "text-good") : word ? "text-warn" : "text-accent";
    parts.push(
      <span key={match.index} className={color}>
        {string ?? text}
      </span>,
      colon ?? "",
    );
    last = match.index + text.length;
  }
  parts.push(json.slice(last));
  return parts;
}

export function CodeBlock({ text, label, children, tall }: { text: string; label: string; children?: ReactNode; tall?: boolean }) {
  return (
    <div className="relative rounded-md border border-line bg-canvas">
      <div className="absolute top-1.5 right-1.5 rounded bg-canvas">
        <CopyButton text={text} label={label} />
      </div>
      <pre tabIndex={0} aria-label={label} className={`${tall ? "" : "max-h-80"} overflow-auto p-3 pr-10 font-mono text-xs leading-5 break-words whitespace-pre-wrap`}>
        {children ?? text}
      </pre>
    </div>
  );
}

export function JsonBlock({ value, label }: { value: unknown; label: string }) {
  const text = JSON.stringify(value, null, 2);
  return (
    <CodeBlock text={text} label={label}>
      {highlight(text)}
    </CodeBlock>
  );
}
