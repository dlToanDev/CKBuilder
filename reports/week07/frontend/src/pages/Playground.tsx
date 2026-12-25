import { RotateCcw, Send } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CodeBlock } from "../components/Code";
import { ExchangePanel } from "../components/ExchangePanel";
import { Button, Card, Loading, Notice, PageIntro } from "../components/ui";
import { useApi } from "../hooks/useApi";
import { usePaidRequest } from "../hooks/usePaidRequest";
import type { CatalogApi, Settings } from "../services/api";

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function jsonProblem(text: string): string | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

function curlExample(api: CatalogApi, body: string): string {
  const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
  const compact = jsonProblem(body) ? body : JSON.stringify(JSON.parse(body));
  return [`curl -i -X POST ${window.location.origin}${api.path}`, `  -H 'Content-Type: application/json'`, `  -H 'X-Client-Key: my-client-key-0001'`, `  -d ${quoted(compact)}`].join(" \\\n");
}

function PlaygroundFor({ apis }: { apis: CatalogApi[] }) {
  const [params, setParams] = useSearchParams();
  const flow = usePaidRequest();
  const { data: settings } = useApi<Settings>("/api/settings");
  // The link decides first, then a request that is still open, then the first API.
  const api = apis.find((a) => a.id === params.get("api")) ?? apis.find((a) => a.path === flow.exchange?.path) ?? apis[0];
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const { exchange } = flow;
    const open = exchange && apis.find((a) => a.path === exchange.path);
    return open && !jsonProblem(exchange.body) ? { [open.id]: pretty(JSON.parse(exchange.body)) } : {};
  });
  const body = drafts[api.id] ?? pretty(api.sample);
  const problem = jsonProblem(body);
  const setBody = (text: string) => setDrafts({ ...drafts, [api.id]: text });
  // A response of another API next to this form would be misleading.
  const exchange = flow.exchange?.path === api.path ? flow.exchange : null;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[55fr_45fr]">
      <div className="min-w-0 space-y-4">
        <Card title="Request">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-48 flex-1">
              <span className="mb-1.5 block font-medium">API</span>
              <select value={api.id} disabled={flow.busy !== null} onChange={(e) => setParams({ api: e.target.value }, { replace: true })} className="field w-full">
                {apis.map((a) => <option key={a.id} value={a.id}>{a.name}: {a.priceCkb} CKB</option>)}
              </select>
            </label>
            <p className="flex h-9 min-w-48 flex-1 items-center rounded-md border border-line bg-canvas px-3 font-mono text-xs">
              <span className="mr-2 font-semibold text-accent">{api.method}</span>{api.path}
            </p>
          </div>
          <div className="mt-4 mb-1.5 flex items-center justify-between">
            <label htmlFor="request-body" className="font-medium">JSON body</label>
            <button type="button" onClick={() => setBody(pretty(api.sample))} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
              <RotateCcw aria-hidden className="size-3.5" />Use sample input
            </button>
          </div>
          <textarea
            id="request-body"
            spellCheck={false}
            rows={9}
            value={body}
            aria-invalid={problem !== null}
            aria-describedby="request-hint"
            onChange={(e) => setBody(e.target.value)}
            className={`block w-full resize-y rounded-md border bg-surface p-3 font-mono text-xs leading-5 ${problem ? "border-bad" : "border-line"}`}
          />
          <p id="request-hint" className={`mt-1.5 text-xs ${problem ? "text-bad" : "text-muted"}`}>
            {problem ?? api.description}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={Send} disabled={problem !== null || flow.busy !== null} onClick={() => void flow.send(api.path, body)}>
              {flow.busy === "sending" ? "Sending…" : "Send request"}
            </Button>
            <span className="text-muted">Costs {api.priceCkb} CKB. Nothing is charged until you pay the invoice.</span>
          </div>
        </Card>
        <Card title="cURL example">
          <CodeBlock text={curlExample(api, body)} label="cURL example" />
          <p className="mt-2 text-xs text-muted">This sends the same request from a terminal. After paying, repeat it with the X-Request-Id header to get the result.</p>
        </Card>
      </div>
      <ExchangePanel {...flow} exchange={exchange} settings={settings} />
    </div>
  );
}

export function Playground() {
  const { data, error } = useApi<{ apis: CatalogApi[] }>("/api/catalog");
  return (
    <>
      <PageIntro title="API Playground">Send a request, pay its invoice over Fiber and get the result.</PageIntro>
      {data ? <PlaygroundFor apis={data.apis} /> : error ? <Notice tone="bad">{error.message}</Notice> : <Loading what="APIs" />}
    </>
  );
}
