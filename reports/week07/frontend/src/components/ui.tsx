import { Check, CircleAlert, Copy, type LucideIcon } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { RequestStatus } from "../services/api";
import { shortHash, statusLabel } from "../services/format";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export function Card({ title, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx("min-w-0 rounded-lg border border-line bg-surface", className)}>
      {title && (
        <header className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

export function PageIntro({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-muted">{children}</p>
      </div>
      {action}
    </div>
  );
}

type Tone = "good" | "warn" | "bad" | "info" | "plain";
const TONES: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  info: "bg-accent-soft text-accent",
  plain: "bg-canvas text-muted ring-1 ring-line ring-inset",
};

export function Badge({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx("inline-flex h-5.5 items-center gap-1.5 rounded px-2 text-xs font-medium whitespace-nowrap", TONES[tone])}>
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<RequestStatus, Tone> = {
  CREATED: "plain",
  PAYMENT_REQUIRED: "warn",
  PAYMENT_PENDING: "info",
  PAID: "good",
  EXECUTING: "info",
  COMPLETED: "good",
  EXPIRED: "plain",
  PAYMENT_FAILED: "bad",
  EXECUTION_FAILED: "bad",
};
export const StatusBadge = ({ status }: { status: RequestStatus }) => <Badge tone={STATUS_TONE[status]}>{statusLabel(status)}</Badge>;

export function Button({ variant = "secondary", icon: Icon, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary"; icon?: LucideIcon }) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55",
        variant === "primary" ? "bg-accent text-white hover:bg-blue-700" : "border border-line bg-surface hover:bg-canvas",
        className,
      )}
      {...rest}
    >
      {Icon && <Icon aria-hidden className="size-4" />}
      {children}
    </button>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1500);
  };
  const Icon = state === "copied" ? Check : state === "failed" ? CircleAlert : Copy;
  const title = state === "copied" ? "Copied" : state === "failed" ? "The browser blocked copying" : `Copy ${label}`;
  return (
    <button type="button" onClick={copy} title={title} aria-label={title} className="inline-grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-canvas hover:text-ink">
      <Icon aria-hidden className={cx("size-3.5", state === "copied" && "text-good", state === "failed" && "text-bad")} />
    </button>
  );
}

/** Short hash with the full value in the tooltip and behind the copy button. */
export function Hash({ value, label, full }: { value: string; label: string; full?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-0.5">
      <span title={value} className={cx("font-mono text-xs", full && "break-all")}>
        {full ? value : shortHash(value)}
      </span>
      <CopyButton text={value} label={label} />
    </span>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4 py-0.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

export function Notice({ tone, children }: { tone: "warn" | "bad" | "info"; children: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cx("flex items-start gap-2 rounded-md px-3 py-2.5", TONES[tone])}>
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium">{title}</p>
      <div className="mx-auto mt-1 max-w-md text-muted">{children}</div>
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="px-4 py-10 text-center text-muted">Loading {what}…</p>;
}
