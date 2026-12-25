import { ArrowLeftRight, BookOpen, ExternalLink, LayoutGrid, Menu, Network, Play, Settings, Store, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Badge } from "../components/ui";
import { useApi } from "../hooks/useApi";
import { NetworkContext, type NetworkState } from "../hooks/useNetwork";
import type { NetworkStatus, Settings as SettingsData } from "../services/api";

const REPOSITORY = "https://github.com/dlToanDev/CKBuilder";
const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: "/", label: "Overview", icon: LayoutGrid },
  { to: "/marketplace", label: "API Marketplace", icon: Store },
  { to: "/playground", label: "API Playground", icon: Play },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { to: "/network", label: "Fiber Network", icon: Network },
  { to: "/docs", label: "Documentation", icon: BookOpen },
  { to: "/settings", label: "Settings", icon: Settings },
];

function NetworkBadge({ data, error }: NetworkState) {
  if (error) return <Badge tone="bad">Gateway offline</Badge>;
  if (!data) return <Badge tone="plain">Checking network</Badge>;
  if (data.status === "operational") return <Badge tone="good">Fiber operational</Badge>;
  return data.status === "degraded" ? <Badge tone="warn">Fiber degraded</Badge> : <Badge tone="bad">Fiber unavailable</Badge>;
}

function Sidebar({ network, onNavigate }: { network: NetworkState; onNavigate: () => void }) {
  const { data: settings } = useApi<SettingsData>("/api/settings");
  const online = network.error ? 0 : (network.data?.nodes.filter((n) => n.online).length ?? null);
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-5">
        <img src="/logo.svg" alt="" className="size-7" />
        <span className="font-semibold tracking-tight">Fiber API Pay</span>
      </div>
      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex h-9 items-center gap-3 rounded-md px-3 font-medium ${isActive ? "bg-accent-soft text-accent" : "text-muted hover:bg-canvas hover:text-ink"}`
            }
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1.5 border-t border-line p-5 text-xs text-muted">
        <p className="flex items-center gap-2 font-medium text-ink">
          <span aria-hidden className="size-1.5 rounded-full bg-accent" />
          Local Devnet
        </p>
        <p>{online === null ? "Checking Fiber nodes" : `${online} of 3 Fiber nodes online`}</p>
        <p>Built on Nervos CKB{settings && `, v${settings.version}`}</p>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const network = useApi<NetworkStatus>("/api/network/status", 5_000);
  const title = NAV.find((n) => n.to === pathname)?.label ?? "Not found";

  useEffect(() => {
    document.title = `${title} · Fiber API Pay`;
    window.scrollTo(0, 0);
  }, [title]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  return (
    <NetworkContext value={network}>
      <aside className="fixed inset-y-0 left-0 hidden w-58 border-r border-line bg-surface lg:block">
        <Sidebar network={network} onNavigate={() => {}} />
      </aside>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-ink/40" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-surface shadow-xl">
            <button type="button" aria-label="Close menu" className="absolute top-4 right-3 grid size-8 place-items-center rounded text-muted hover:bg-canvas" onClick={() => setMenuOpen(false)}>
              <X aria-hidden className="size-4" />
            </button>
            <Sidebar network={network} onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-58">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
          <button type="button" aria-label="Open menu" className="grid size-9 place-items-center rounded-md border border-line lg:hidden" onClick={() => setMenuOpen(true)}>
            <Menu aria-hidden className="size-4" />
          </button>
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1 truncate">
            <span className="hidden text-muted sm:inline">Local Devnet / </span>
            <span className="font-medium">{title}</span>
          </nav>
          <NetworkBadge {...network} />
          <a href={REPOSITORY} target="_blank" rel="noreferrer" className="hidden h-9 items-center gap-2 rounded-md border border-line px-3 font-medium hover:bg-canvas sm:inline-flex">
            GitHub
            <ExternalLink aria-hidden className="size-3.5 text-muted" />
          </a>
        </header>
        <main className="mx-auto max-w-360 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </NetworkContext>
  );
}
