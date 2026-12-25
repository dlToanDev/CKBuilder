import { useState, type ReactNode } from "react";
import type { Activity } from "../services/api";
import { API_NAMES } from "../services/format";

const PLOT = 168;
const TICKS = [0, 1, 2, 3, 4];

/** A round axis step so that four steps cover the maximum: 1, 2, 5, 10, 20, 50, … */
function axisStep(max: number): number {
  for (let unit = 1; ; unit *= 10) for (const m of [1, 2, 5]) if (unit * m * 4 >= max) return unit * m;
}

function bucketLabel(iso: string, range: Activity["range"]) {
  const date = new Date(iso);
  return range === "7d"
    ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })
    : date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

const Key = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className={`size-2.5 rounded-xs ${className}`} />
    {children}
  </span>
);

export function ActivityChart({ activity }: { activity: Activity }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const { series, range } = activity;
  const step = axisStep(Math.max(...series.map((b) => b.paid + b.unpaid)));
  const top = step * 4;
  const every = Math.ceil(series.length / 6);
  const active = hovered === null ? null : series[hovered];
  return (
    <figure>
      <figcaption className="mb-3 flex gap-4 text-xs text-muted">
        <Key className="bg-accent">Paid</Key>
        <Key className="bg-quiet">Not paid</Key>
      </figcaption>
      <div className="flex">
        <div aria-hidden className="relative w-8 shrink-0 text-xs text-muted tabular-nums" style={{ height: PLOT }}>
          {TICKS.map((i) => (
            <span key={i} className="absolute right-2 translate-y-1/2" style={{ bottom: (i / 4) * PLOT }}>
              {i * step}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height: PLOT }}>
            {TICKS.map((i) => (
              <span key={i} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ bottom: (i / 4) * PLOT }} />
            ))}
            <div className="absolute inset-0 flex items-end" onPointerLeave={() => setHovered(null)}>
              {series.map((bucket, i) => (
                <button
                  key={bucket.start}
                  type="button"
                  className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 ${hovered === i ? "bg-accent/10" : ""}`}
                  aria-label={`${bucketLabel(bucket.start, range)}: ${bucket.paid} paid, ${bucket.unpaid} not paid`}
                  onPointerEnter={() => setHovered(i)}
                  onFocus={() => setHovered(i)}
                  onBlur={() => setHovered(null)}
                >
                  {bucket.unpaid > 0 && <span className="w-3/5 max-w-6 rounded-t bg-quiet" style={{ height: (bucket.unpaid / top) * PLOT }} />}
                  {bucket.paid > 0 && (
                    <span className={`w-3/5 max-w-6 bg-accent ${bucket.unpaid ? "" : "rounded-t"}`} style={{ height: (bucket.paid / top) * PLOT }} />
                  )}
                </button>
              ))}
            </div>
            {active && hovered !== null && (
              <div
                className="pointer-events-none absolute top-0 z-10 rounded-md border border-line bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-md"
                style={hovered < series.length / 2 ? { left: `${((hovered + 1) / series.length) * 100}%` } : { right: `${(1 - hovered / series.length) * 100}%` }}
              >
                <p className="mb-1 text-muted">{bucketLabel(active.start, range)}</p>
                <p>
                  <strong>{active.paid}</strong> paid
                </p>
                <p>
                  <strong>{active.unpaid}</strong> not paid
                </p>
              </div>
            )}
          </div>
          <div aria-hidden className="mt-2 flex h-4 text-xs text-muted">
            {series.map((bucket, i) => (
              <span key={bucket.start} className="flex min-w-0 flex-1 justify-center">
                {/* Counted from the right, so the current period always has a label. */}
                <span className="whitespace-nowrap">{(series.length - 1 - i) % every === 0 ? bucketLabel(bucket.start, range) : ""}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}

export function UsageChart({ usage }: { usage: Activity["usage"] }) {
  const max = Math.max(1, ...usage.map((u) => u.requests));
  return (
    <ul className="space-y-4">
      {usage.map(({ api, requests, paid }) => (
        <li key={api}>
          <div className="mb-1.5 flex justify-between gap-3">
            <span>{API_NAMES[api]}</span>
            <span className="text-muted tabular-nums">
              <strong className="font-semibold text-ink">{requests}</strong> {requests === 1 ? "request" : "requests"}, {paid} paid
            </span>
          </div>
          <div className="h-2 rounded-r bg-canvas">
            <div className="h-2 rounded-r bg-accent" style={{ width: `${(requests / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
