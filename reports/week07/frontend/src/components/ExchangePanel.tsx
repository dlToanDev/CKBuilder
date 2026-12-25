import { RotateCw, Zap } from "lucide-react";
import type { usePaidRequest } from "../hooks/usePaidRequest";
import type { Receipt, Settings } from "../services/api";
import { formatMs, formatTime } from "../services/format";
import { JsonBlock } from "./Code";
import { InvoiceQr } from "./InvoiceQr";
import { PaymentStages } from "./PaymentStages";
import { Badge, Button, Card, CopyButton, EmptyState, Hash, Notice, Row, StatusBadge } from "./ui";

type Flow = Pick<ReturnType<typeof usePaidRequest>, "exchange" | "busy" | "pay" | "collect">;

/** Validation errors list what is wrong with each field. */
function issuesOf(body: unknown): string[] {
  const { issues } = (body ?? {}) as { issues?: { path: string; message: string }[] };
  return issues?.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)) ?? [];
}

function ReceiptCard({ receipt }: { receipt: Receipt }) {
  return (
    <Card title="Payment receipt" action={<Badge tone="good">Verified by merchant</Badge>}>
      <dl>
        <Row label="Request ID"><Hash value={receipt.requestId} label="request ID" /></Row>
        {receipt.paymentHash && <Row label="Payment hash"><Hash value={receipt.paymentHash} label="payment hash" /></Row>}
        <Row label="Amount paid">{receipt.amountCkb} CKB</Row>
        <Row label="Routing fee">{receipt.feeCkb === null ? "Not available" : `${receipt.feeCkb} CKB`}</Row>
        <Row label="Settlement time">{receipt.durationMs === null ? "Not measured" : formatMs(receipt.durationMs)}</Row>
        <Row label="Route"><span title={receipt.routeBasis ?? undefined}>{receipt.route?.join(" → ") ?? "Not proven"}</span></Row>
        <Row label="Verified">{formatTime(receipt.verifiedAt)}</Row>
      </dl>
    </Card>
  );
}

export function ExchangePanel({ exchange, busy, pay, collect, settings }: Flow & { settings: Settings | null }) {
  const { quote, payment, paid, error } = exchange ?? {};
  const status = payment?.status;
  const open = status === "PAYMENT_REQUIRED" || status === "PAYMENT_PENDING" || status === "PAYMENT_FAILED";
  const http = exchange?.httpStatus;
  return (
    <div className="min-w-0 space-y-4">
      <Card title="Payment progress" action={status && <StatusBadge status={status} />}>
        <PaymentStages exchange={exchange} />
      </Card>

      {!exchange && (
        <Card>
          <EmptyState title={busy === "sending" ? "Sending the request…" : "No request yet"}>
            {busy !== "sending" && "Send a request. The gateway answers with HTTP 402 and a Fiber invoice."}
          </EmptyState>
        </Card>
      )}

      {error && (
        <Notice tone="bad">
          <strong className="font-semibold">{error.code}</strong>
          <p>{error.message}</p>
          {issuesOf(error.body).map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
          {status === "EXECUTION_FAILED" && <Button className="mt-2" icon={RotateCw} onClick={() => void collect()}>Try again without paying</Button>}
        </Notice>
      )}
      {status === "EXPIRED" && <Notice tone="warn">This invoice expired without a payment. Send the request again to get a new one.</Notice>}

      {paid && (
        <>
          <Card title="API result" action={<Badge tone="good" dot={false}>HTTP {http}</Badge>}>
            <JsonBlock value={paid.result} label="API result" />
          </Card>
          <ReceiptCard receipt={paid.receipt} />
        </>
      )}

      {quote && !paid && (
        <Card title="Fiber invoice" action={<Badge tone="warn" dot={false}>HTTP 402</Badge>}>
          <div className="flex flex-wrap gap-4">
            <InvoiceQr invoice={quote.invoice} />
            <dl className="min-w-56 flex-1">
              <Row label="Amount"><strong className="font-semibold">{quote.amountCkb} CKB</strong></Row>
              <Row label="Request ID"><Hash value={quote.requestId} label="request ID" /></Row>
              <Row label="Payment hash"><Hash value={quote.paymentHash} label="payment hash" /></Row>
              <Row label="Expires">{formatTime(quote.expiresAt)}</Row>
              <Row label="Toan3's node">{payment?.invoice?.nodeStatus ?? "Unknown"}</Row>
            </dl>
          </div>
          <div className="mt-3 flex items-center gap-1 rounded-md border border-line bg-canvas py-1 pr-1 pl-3">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{quote.invoice}</span>
            <CopyButton text={quote.invoice} label="invoice" />
          </div>
          {open && (
            <div className="mt-4">
              {settings?.demoPayer.enabled ? (
                <>
                  <Button variant="primary" icon={Zap} className="w-full" disabled={busy !== null} onClick={() => void pay()}>
                    {busy === "paying" ? "Paying through Toan2…" : status === "PAYMENT_PENDING" ? "Check the payment again" : "Pay with Devnet Toan1"}
                  </Button>
                  <p className="mt-2 text-xs text-muted">Devnet only: the gateway pays from Toan1's local test node. You can also pay this invoice from any other node on this Devnet.</p>
                </>
              ) : (
                settings && <Notice tone="info">The demo payer is off ({settings.demoPayer.blockedBy}). Pay the invoice from your own Fiber node; this page notices the payment.</Notice>
              )}
            </div>
          )}
        </Card>
      )}
      {quote && !paid && (
        <Card title="HTTP response">
          <JsonBlock value={quote} label="HTTP response" />
        </Card>
      )}
    </div>
  );
}
