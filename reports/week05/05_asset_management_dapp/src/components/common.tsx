import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { TxState } from "../state/txFlow";

export class ErrorBoundary extends Component<{ children: ReactNode; label: string }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="card error" role="alert">
          <strong>{this.props.label} failed to render.</strong>
          <p>{this.state.error.message}</p>
          <button onClick={() => this.setState({ error: undefined })}>Retry</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Loading({ what }: { what: string }) {
  return <p className="muted" role="status">Loading {what}…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted empty">{children}</p>;
}

export function ErrorNote({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="note error" role="alert">
      {error} {onRetry && <button className="link" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function Badge({ tone, children }: { tone: "ok" | "warn" | "bad" | "info"; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Review/confirm dialog: nothing is signed until the user confirms here. */
export function ConfirmDialog({
  state,
  onConfirm,
  onCancel,
}: {
  state: TxState;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const open = state.phase === "review" || state.phase === "signing";

  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && state.phase === "review" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, state.phase, onCancel]);

  if (!open) return null;
  const needsText = !!state.confirmText;
  const allowed = !needsText || typed.trim() === state.confirmText;

  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
        <h2 id="dlg-title">Review: {state.label}</h2>
        <dl className="rows">
          {state.summary?.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {needsText && (
          <label className="field">
            <span>
              This is irreversible. Type <code>{state.confirmText}</code> to confirm
            </span>
            <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
        <p className="muted small">Signing is done by the local Devnet dev wallet. Network is re-checked before signing.</p>
        <div className="actions">
          <button onClick={onCancel} disabled={state.phase === "signing"}>Cancel</button>
          <button ref={confirmRef} className="primary" onClick={onConfirm} disabled={!allowed || state.phase === "signing"}>
            {state.phase === "signing" ? "Signing…" : "Sign & send"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function TxStatus({ state }: { state: TxState }) {
  if (state.phase === "idle" || state.phase === "review") return null;
  const tone = state.phase === "committed" ? "ok" : state.phase === "failed" ? "bad" : "info";
  const text: Record<string, string> = {
    building: "Building transaction…",
    signing: "Waiting for wallet signature…",
    submitted: "Submitted, waiting for commitment…",
    committed: "Committed on Devnet",
    failed: state.rejected ? "Rejected by wallet" : "Failed",
  };
  return (
    <div className={`txstatus ${tone}`} role="status" aria-live="polite">
      <strong>{state.label}:</strong> {text[state.phase]}
      {state.txHash && <code className="hash">{state.txHash}</code>}
      {state.error && <div className="small">{state.error}</div>}
    </div>
  );
}
