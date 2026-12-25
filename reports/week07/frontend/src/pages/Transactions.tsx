import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { TransactionDrawer } from "../components/TransactionDrawer";
import { TransactionTable } from "../components/TransactionTable";
import { Button, Card, EmptyState, Loading, Notice, PageIntro } from "../components/ui";
import { useApi } from "../hooks/useApi";
import type { TransactionPage } from "../services/api";
import { API_NAMES, statusLabel } from "../services/format";

const STATUSES = ["CREATED", "PAYMENT_REQUIRED", "PAYMENT_PENDING", "PAID", "EXECUTING", "COMPLETED", "EXPIRED", "PAYMENT_FAILED", "EXECUTION_FAILED"];

export function Transactions() {
  const [filters, setFilters] = useState({ search: "", status: "", api: "" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const change = (next: Partial<typeof filters>) => {
    setFilters({ ...filters, ...next });
    setPage(1);
  };
  const query = useDeferredValue(new URLSearchParams({ ...filters, page: String(page), pageSize: "15" }).toString());
  const { data, error } = useApi<TransactionPage>(`/api/transactions?${query}`, 3_000);
  const filtered = Object.values(filters).some(Boolean);
  return (
    <>
      <PageIntro title="Transactions">Every API request and the Fiber payment that belongs to it.</PageIntro>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-52 flex-1 sm:max-w-96">
          <Search aria-hidden className="absolute top-2.5 left-3 size-4 text-muted" />
          <input type="search" maxLength={80} aria-label="Search by request ID or payment hash" placeholder="Request ID or payment hash" value={filters.search} onChange={(e) => change({ search: e.target.value })} className="field w-full pl-9" />
        </label>
        <select aria-label="Status" value={filters.status} onChange={(e) => change({ status: e.target.value })} className="field">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <select aria-label="API" value={filters.api} onChange={(e) => change({ api: e.target.value })} className="field">
          <option value="">All APIs</option>
          {Object.entries(API_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {error && <div className="mb-4"><Notice tone="bad">{error.message}</Notice></div>}
      <Card flush>
        {!data ? !error && <Loading what="transactions" /> : data.items.length ? <TransactionTable items={data.items} onSelect={setSelected} /> : (
          <EmptyState title={filtered ? "No transaction matches" : "No transactions yet"}>
            {filtered ? "Change the search or the filters." : "Send a request from the API Playground to create the first one."}
          </EmptyState>
        )}
        {data && data.total > 0 && (
          <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-muted">
            <span>{data.total} {data.total === 1 ? "transaction" : "transactions"}</span>
            <span className="flex items-center gap-2">
              <Button aria-label="Previous page" className="size-9 px-0!" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)} />
              Page {data.page} of {data.pages}
              <Button aria-label="Next page" className="size-9 px-0!" icon={ChevronRight} disabled={page >= data.pages} onClick={() => setPage(page + 1)} />
            </span>
          </footer>
        )}
      </Card>
      {selected && <TransactionDrawer requestId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
