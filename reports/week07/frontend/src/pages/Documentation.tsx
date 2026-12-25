import type { ReactNode } from "react";
import { ERROR_CODES } from "../../../src/gateway/error-codes";
import { CodeBlock } from "../components/Code";
import { Notice, PageIntro } from "../components/ui";
import { useApi } from "../hooks/useApi";
import type { CatalogApi } from "../services/api";

const SECTIONS = [
  ["quick-start", "Quick start"],
  ["authentication", "Client keys"],
  ["apis", "Available APIs"],
  ["workflow", "HTTP 402 workflow"],
  ["invoices", "Invoices"],
  ["verification", "Payment verification"],
  ["typescript", "TypeScript client"],
  ["machines", "Machine-to-machine"],
  ["errors", "Error codes"],
  ["architecture", "Architecture"],
  ["limits", "Security limits"],
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number][0]; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-b border-line py-7 first:pt-0 last:border-0">
      <h2 className="mb-3 text-base font-semibold">{SECTIONS.find(([key]) => key === id)![1]}</h2>
      <div className="space-y-3 leading-6">{children}</div>
    </section>
  );
}

const C = ({ children }: { children: ReactNode }) => <code className="rounded bg-canvas px-1 py-0.5 font-mono text-xs ring-1 ring-line">{children}</code>;

export function Documentation() {
  const { data } = useApi<{ apis: CatalogApi[] }>("/api/catalog");
  const origin = window.location.origin;
  const quickStart = `# 1. Ask for the result. The answer is HTTP 402 with an invoice.
curl -i -X POST ${origin}/api/v1/hash \\
  -H 'Content-Type: application/json' \\
  -H 'X-Client-Key: my-client-key-0001' \\
  -d '{"data":"Nervos CKB"}'

# 2. Pay the invoice. On the local Devnet, Toan1 can do it for you.
curl -X POST ${origin}/api/demo/pay \\
  -H 'Content-Type: application/json' \\
  -H 'X-Client-Key: my-client-key-0001' \\
  -d '{"requestId":"req_..."}'

# 3. Send the same request again with its ID. The answer is HTTP 200.
curl -X POST ${origin}/api/v1/hash \\
  -H 'Content-Type: application/json' \\
  -H 'X-Client-Key: my-client-key-0001' \\
  -H 'X-Request-Id: req_...' \\
  -d '{"data":"Nervos CKB"}'`;
  const typescript = `const headers = {
  "Content-Type": "application/json",
  "X-Client-Key": clientKey,
};
const body = JSON.stringify({ data: "Nervos CKB" });
const url = "${origin}/api/v1/hash";

const first = await fetch(url, {
  method: "POST",
  headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
  body,
});
if (first.status !== 402) throw new Error(await first.text());
const quote = await first.json();

// Check the price before paying from your own Fiber node.
if (BigInt(quote.amountShannons) > 10_000_000n) throw new Error("Too expensive");
await payWithYourFiberNode(quote.invoice);

const second = await fetch(url, {
  method: "POST",
  headers: { ...headers, "X-Request-Id": quote.requestId },
  body,
});
const { result, receipt } = await second.json();`;
  return (
    <>
      <PageIntro title="Documentation">How to call a paid API and how the gateway checks the payment.</PageIntro>
      <div className="grid gap-8 lg:grid-cols-[11rem_minmax(0,46rem)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-22 space-y-1.5">
            {SECTIONS.map(([id, title]) => <li key={id}><a href={`#${id}`} className="text-muted hover:text-accent">{title}</a></li>)}
          </ul>
        </nav>
        <div className="min-w-0 rounded-lg border border-line bg-surface p-5 sm:p-7">
          <Section id="quick-start">
            <p>Three calls are enough. Replace <C>req_...</C> with the request ID from the first answer.</p>
            <CodeBlock tall text={quickStart} label="quick start" />
          </Section>
          <Section id="authentication">
            <p>There are no accounts. A client picks a random key of 16 to 128 characters and sends it as <C>X-Client-Key</C>. Requests made with a key can be read, paid through the demo payer and collected only with that key. If the first call has no key, the gateway creates one and returns it as <C>clientKey</C>.</p>
            <p>Treat the key like a password. The gateway stores only its SHA-256 hash.</p>
            <Notice tone="warn">The dashboard and the transaction list have no login. They are meant for the person who runs the gateway on this computer.</Notice>
          </Section>
          <Section id="apis">
            <div className="overflow-x-auto rounded-md border border-line">
              <table className="w-full">
                <thead><tr><th className="th">API</th><th className="th">Endpoint</th><th className="th">Sample body</th><th className="th text-right!">Price</th></tr></thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {data?.apis.map((a) => (
                    <tr key={a.id}>
                      <td className="td">{a.name}</td>
                      <td className="td font-mono text-xs">{a.method} {a.path}</td>
                      <td className="td max-w-52 truncate font-mono text-xs" title={JSON.stringify(a.sample)}>{JSON.stringify(a.sample)}</td>
                      <td className="td text-right">{a.priceCkb} CKB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          <Section id="workflow">
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>The gateway validates the input. Invalid input gets HTTP 400 and no invoice.</li>
              <li>It stores the request and asks Toan3's node for an invoice.</li>
              <li>It answers HTTP 402 with the invoice, the price and the request ID.</li>
              <li>The client pays the invoice from its own Fiber node.</li>
              <li>The client sends the same request again with <C>X-Request-Id</C>.</li>
              <li>The gateway checks the payment on Toan3's node, runs the API once and returns the result.</li>
            </ol>
            <p>Repeating step 5 is safe: it returns the stored result. Send an <C>Idempotency-Key</C> with the first call to make that call safe to repeat too.</p>
            <p>This is the project's own use of HTTP 402. It does not implement x402 or another payment standard.</p>
          </Section>
          <Section id="invoices">
            <p>Each request gets its own invoice for the exact price in shannons (1 CKB = 100,000,000 shannons). The invoice description contains the request ID and the start of the payload hash. An invoice that is not paid in time expires, and the request then answers HTTP 410.</p>
          </Section>
          <Section id="verification">
            <p>A request becomes paid only when Toan3's node reports its invoice as <C>Paid</C>. The gateway then compares the payment hash, the amount and the description with the stored request. A success message from the payer is never enough.</p>
            <p>The routing fee and the route are read from Toan1's node for information only. The fields stay empty when they cannot be proven.</p>
          </Section>
          <Section id="typescript">
            <CodeBlock tall text={typescript} label="TypeScript client" />
          </Section>
          <Section id="machines">
            <p>The repository contains a complete client that quotes, pays and collects without a person. It refuses prices above a limit you set.</p>
            <CodeBlock tall text={`npm run consumer\nnpm run consumer -- text-analytics '{"text":"hello fiber"}'\nnpm run consumer -- --max 0.02 sha256-hash`} label="command-line consumer" />
          </Section>
          <Section id="errors">
            <p>Errors are JSON objects with <C>error</C> and <C>message</C>.</p>
            <div className="overflow-x-auto rounded-md border border-line">
              <table className="w-full">
                <thead><tr><th className="th">HTTP</th><th className="th">Code</th><th className="th">Meaning</th></tr></thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {Object.entries(ERROR_CODES).map(([code, { status, meaning }]) => (
                    <tr key={code}>
                      <td className="td tabular-nums">{status}</td>
                      <td className="td font-mono text-xs">{code}</td>
                      <td className="td min-w-64 whitespace-normal!">{meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          <Section id="architecture">
            <CodeBlock
              label="architecture"
              text={`Client ──HTTP──▶ Gateway (Express, SQLite) ──RPC──▶ Toan3: invoices, payment status\n   │\n   └──RPC──▶ Toan1 ══channel══▶ Toan2 ══channel══▶ Toan3`}
            />
            <p>Each request moves through CREATED, PAYMENT_REQUIRED, PAYMENT_PENDING, PAID, EXECUTING and COMPLETED. Side states are EXPIRED, PAYMENT_FAILED and EXECUTION_FAILED. Every change is stored with an event in one database transaction.</p>
          </Section>
          <Section id="limits">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Local Devnet only. Devnet CKB has no value.</li>
              <li>The gateway has no TLS and no operator login, so it must stay on a loopback address.</li>
              <li>One gateway process per database. Several processes would need shared coordination.</li>
              <li>There are no refunds. If an API fails after payment, the same request can be retried for free.</li>
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}
