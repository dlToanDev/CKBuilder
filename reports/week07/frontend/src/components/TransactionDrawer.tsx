import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useApi } from "../hooks/useApi";
import type { TransactionDetails } from "../services/api";
import { API_NAMES, formatMs, formatTime, statusLabel } from "../services/format";
import { CopyButton, Hash, Loading, Notice, Row, StatusBadge } from "./ui";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-4">
      <h3 className="mb-1.5 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Details({ data }: { data: TransactionDetails }) {
  const { invoice, payment, merchantVerification: check, execution } = data;
  return (
    <>
      <dl className="pb-4">
        <Row label="Status"><StatusBadge status={data.status} /></Row>
        <Row label="Request ID"><Hash value={data.requestId} label="request ID" full /></Row>
        <Row label="API">{API_NAMES[data.api]}</Row>
        <Row label="Price">{data.amountCkb} CKB ({data.amountShannons} shannons)</Row>
        <Row label="Payload hash"><Hash value={data.payloadHash} label="payload hash" /></Row>
        <Row label="Created">{formatTime(data.createdAt)}</Row>
      </dl>
      <Section title="Invoice">
        {invoice ? (
          <dl>
            <Row label="Status on Toan3's node">{invoice.nodeStatus}</Row>
            <Row label="Payment hash"><Hash value={invoice.paymentHash} label="payment hash" /></Row>
            <Row label="Expires">{formatTime(invoice.expiresAt)}</Row>
            <Row label="Invoice">
              <span className="inline-flex items-center font-mono text-xs">{invoice.invoice.slice(0, 22)}…<CopyButton text={invoice.invoice} label="invoice" /></span>
            </Row>
          </dl>
        ) : (
          <p className="text-muted">No invoice was created.</p>
        )}
      </Section>
      <Section title="Payment">
        {payment ? (
          <dl>
            <Row label="Status">{statusLabel(payment.status)}</Row>
            <Row label="Paid by">{payment.source === "demo-payer" ? "Toan1, through the demo button" : "The client's own Fiber node"}</Row>
            <Row label="Routing fee">{payment.feeCkb === null ? "Not available" : `${payment.feeCkb} CKB`}</Row>
            <Row label="Duration">{payment.durationMs === null ? "Not measured" : formatMs(payment.durationMs)}</Row>
            <Row label="Route">{payment.route?.join(" → ") ?? "Not proven"}</Row>
            {payment.routeBasis && <p className="mt-1 text-xs text-muted">Route evidence: {payment.routeBasis}.</p>}
            {payment.failureReason && <div className="mt-2"><Notice tone="bad">{payment.failureReason}</Notice></div>}
          </dl>
        ) : (
          <p className="text-muted">No payment has been seen.</p>
        )}
      </Section>
      <Section title="Merchant verification">
        {check.verified ? (
          <dl>
            <Row label="Confirmed by Toan3">{formatTime(check.verifiedAt)}</Row>
            <Row label="Amount">{check.amountCkb} CKB, {check.amountMatches ? "matches the price" : "does not match"}</Row>
          </dl>
        ) : (
          <p className="text-muted">The merchant node has not confirmed a payment.</p>
        )}
      </Section>
      <Section title="API execution">
        {execution ? (
          <dl>
            <Row label="Status">{statusLabel(execution.status)}</Row>
            <Row label="Runs">{execution.attempts}</Row>
            <Row label="Finished">{formatTime(execution.finishedAt)}</Row>
          </dl>
        ) : (
          <p className="text-muted">The API has not run.</p>
        )}
      </Section>
      <Section title="Timeline">
        <ol className="mt-2 space-y-3 border-l border-line pl-4">
          {data.events.map((event, i) => (
            <li key={i} className="relative">
              <span aria-hidden className="absolute top-1.5 -left-[20.5px] size-2 rounded-full bg-accent" />
              <p className="flex justify-between gap-3">
                <span className="font-medium">{statusLabel(event.type)}</span>
                <span className="shrink-0 text-xs text-muted tabular-nums">{new Date(event.at).toISOString().slice(11, 23)} UTC</span>
              </p>
              {event.to && <p className="text-xs text-muted">{event.from ? `${event.from} → ${event.to}` : event.to}</p>}
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}

export function TransactionDrawer({ requestId, onClose }: { requestId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error } = useApi<TransactionDetails>(`/api/transactions/${requestId}`, 2_000);
  // showModal() brings focus handling, Escape and the backdrop with it.
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-label="Transaction details"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-lg bg-surface text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="min-h-full">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-line bg-surface px-5">
          <h2 className="font-semibold">Transaction details</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="grid size-8 place-items-center rounded text-muted hover:bg-canvas">
            <X aria-hidden className="size-4" />
          </button>
        </header>
        <div className="p-5">{data ? <Details data={data} /> : error ? <Notice tone="bad">{error.message}</Notice> : <Loading what="details" />}</div>
      </div>
    </dialog>
  );
}
