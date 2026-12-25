import { Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { API_ICONS } from "../components/apiIcons";
import { Badge, Card, EmptyState, Loading, Notice, PageIntro } from "../components/ui";
import { useApi } from "../hooks/useApi";
import { useNetwork } from "../hooks/useNetwork";
import type { CatalogApi } from "../services/api";

export function Marketplace() {
  const { data, error } = useApi<{ apis: CatalogApi[] }>("/api/catalog");
  const { data: network } = useNetwork();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  // An API can be sold only while the merchant's node can create an invoice.
  const merchantOnline = network?.nodes.find((n) => n.name === "Toan3")?.online;

  if (!data) return error ? <Notice tone="bad">{error.message}</Notice> : <Loading what="APIs" />;
  const categories = [...new Set(data.apis.map((a) => a.category))];
  const words = search.trim().toLowerCase();
  const shown = data.apis.filter((a) => (!category || a.category === category) && `${a.name} ${a.description} ${a.path}`.toLowerCase().includes(words));
  return (
    <>
      <PageIntro title="API Marketplace">Pay per request. Build without subscriptions.</PageIntro>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-0 flex-1 sm:max-w-80">
          <Search aria-hidden className="absolute top-2.5 left-3 size-4 text-muted" />
          <input type="search" aria-label="Search APIs" placeholder="Search APIs" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full pl-9" />
        </label>
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="field">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      {shown.length === 0 && <Card><EmptyState title="No API matches">Try another word or category.</EmptyState></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((api) => {
          const Icon = API_ICONS[api.id];
          return (
            <article key={api.id} className="flex flex-col rounded-lg border border-line bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-md bg-accent-soft text-accent"><Icon aria-hidden className="size-4.5" /></span>
                  <div>
                    <h2 className="font-semibold">{api.name}</h2>
                    <p className="text-xs text-muted">{api.category}</p>
                  </div>
                </div>
                {merchantOnline === undefined ? <Badge tone="plain">Checking</Badge> : <Badge tone={merchantOnline ? "good" : "bad"}>{merchantOnline ? "Available" : "Unavailable"}</Badge>}
              </div>
              <p className="mt-3 text-muted">{api.description}</p>
              <p className="mt-3 font-mono text-xs"><span className="font-semibold text-accent">{api.method}</span> {api.path}</p>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
                <p><strong className="text-base font-semibold">{api.priceCkb} CKB</strong> <span className="text-muted">per request</span></p>
                <Link to={`/playground?api=${api.id}`} className="inline-flex h-9 items-center rounded-md border border-line px-3.5 font-medium hover:bg-canvas">Open Playground</Link>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
