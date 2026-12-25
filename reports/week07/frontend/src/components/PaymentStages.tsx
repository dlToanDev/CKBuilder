import { Check, X } from "lucide-react";
import type { Exchange } from "../hooks/usePaidRequest";

type Stage = "done" | "active" | "failed" | "waiting";

/** The five stages, read from the state the gateway reported and from nothing else. */
function stagesOf(exchange: Exchange | null): [string, Stage][] {
  const payment = exchange?.payment;
  const status = payment?.status;
  const verified = payment?.merchantVerification.verified ?? false;
  const failed = status === "PAYMENT_FAILED" || status === "EXPIRED";
  const pay: Stage = verified ? "done" : failed ? "failed" : exchange?.quote ? "active" : "waiting";
  // Without a quote the only thing that can have failed is the request itself.
  const request: Stage = exchange?.quote || exchange?.paid ? "done" : exchange?.error ? "failed" : "waiting";
  return [
    ["Request", request],
    ["Invoice", payment?.invoice ? "done" : "waiting"],
    ["Payment", pay],
    ["Verification", verified ? "done" : status === "PAYMENT_PENDING" ? "active" : "waiting"],
    ["Result", status === "COMPLETED" ? "done" : status === "EXECUTION_FAILED" ? "failed" : verified ? "active" : "waiting"],
  ];
}

const CIRCLE: Record<Stage, string> = {
  done: "border-good bg-good text-white",
  active: "border-accent bg-surface text-accent",
  failed: "border-bad bg-bad text-white",
  waiting: "border-line bg-surface text-muted",
};
const LABEL: Record<Stage, string> = { done: "done", active: "in progress", failed: "failed", waiting: "not started" };

export function PaymentStages({ exchange }: { exchange: Exchange | null }) {
  const stages = stagesOf(exchange);
  return (
    <ol className="flex">
      {stages.map(([name, stage], i) => (
        <li key={name} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5">
          {i > 0 && <span aria-hidden className={`absolute top-3 right-1/2 left-[-50%] h-px ${stage === "waiting" ? "bg-line" : "bg-good"}`} />}
          <span className={`relative z-10 grid size-6 place-items-center rounded-full border-[1.5px] text-xs font-semibold ${CIRCLE[stage]}`}>
            {stage === "done" ? <Check aria-hidden className="size-3.5" /> : stage === "failed" ? <X aria-hidden className="size-3.5" /> : i + 1}
          </span>
          <span className={`text-xs ${stage === "waiting" ? "text-muted" : "font-medium"}`}>
            {name}
            <span className="sr-only">: {LABEL[stage]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
