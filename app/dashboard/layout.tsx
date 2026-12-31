"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Users,
  AlertTriangle,
  Microscope,
  Gift,
  Brain,
  TrendingUp,
  Settings,
  LogOut,
  X,
  Menu,
  Search,
  MapPin,
  WifiOff,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { checkHealth } from "@/lib/ml-api";
import { AGE_COHORTS } from "@/lib/constants";
import {
  getOfflineQueueCount,
  OFFLINE_QUEUE_EVENT,
} from "@/lib/offline-queue";
import { syncOfflineCaptures } from "@/lib/supabase-data";
import {
  DashboardProvider,
  useDashboardContext,
} from "@/components/dashboard/DashboardContext";
import { Child360Drawer } from "@/components/dashboard/Child360Drawer";
import { CommandPalette } from "@/components/dashboard/CommandPalette";

const NAV_GROUPS = [
  {
    title: "Command & Triage",
    items: [
      { href: "/dashboard", icon: Activity, label: "Executive Overview" },
      { href: "/dashboard/records", icon: Users, label: "Child Health Records" },
    ],
  },
  {
    title: "Clinical & Operations",
    items: [
      { href: "/dashboard/risk", icon: AlertTriangle, label: "Risk Assessment" },
      { href: "/dashboard/deficiency", icon: Microscope, label: "Deficiency Detection" },
      { href: "/dashboard/schemes", icon: Gift, label: "Welfare Schemes" },
    ],
  },
  {
    title: "Intelligence & Governance",
    items: [
      { href: "/dashboard/insights", icon: Brain, label: "AI Insights & XAI" },
      { href: "/dashboard/forecast", icon: TrendingUp, label: "Forecast & Simulator" },
      { href: "/dashboard/admin", icon: Settings, label: "Admin & Audit" },
    ],
  },
];

function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { district, setDistrict, ageBand, setAgeBand, districts, setCmdOpen } =
    useDashboardContext();

  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<{ email?: string; name?: string } | null>(null);
  const [dbConnected, setDbConnected] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [isOnline, setIsOnline] = useState(true);
  const [offlineCount, setOfflineCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const { data: mlHealth, isFetching: mlChecking } = useQuery({
    queryKey: ["ml-health"],
    queryFn: checkHealth,
    staleTime: 60 * 1000,
    retry: 3,
    retryDelay: 5000,
    refetchInterval: (query) =>
      query.state.data?.status === "ok" ? 120 * 1000 : 12 * 1000,
  });

  const refreshQueueCount = useCallback(async () => {
    const count = await getOfflineQueueCount();
    setOfflineCount(count);
  }, []);

  const handleFlushQueue = useCallback(async () => {
    if (syncingQueue) return;
    setSyncingQueue(true);
    try {
      const { synced } = await syncOfflineCaptures();
      await refreshQueueCount();
      if (synced > 0) {
        await queryClient.invalidateQueries();
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [syncingQueue, refreshQueueCount, queryClient]);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    refreshQueueCount();

    const onOnline = () => {
      setIsOnline(true);
      void handleFlushQueue();
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChange = () => void refreshQueueCount();

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    };
  }, [handleFlushQueue, refreshQueueCount]);

  useEffect(() => {
    const supabase = createClient();
    async function checkAuth() {
      try {
        const {
          data: { user: authUser },
        } = await supabase.auth.getUser();
        if (!authUser) {
          router.push("/auth");
          return;
        }
        setUser({
          email: authUser.email,
          name:
            authUser.user_metadata?.full_name ||
            authUser.email?.split("@")[0] ||
            "Portal User",
        });

        const { error } = await supabase
          .from("child_records")
          .select("child_id", { count: "exact", head: true })
          .limit(1);
        setDbConnected(!error);
        setLastSyncedAt(
          new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
        );
      } catch {
        router.push("/auth");
      }
    }
    checkAuth();
  }, [router]);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut().catch(() => {});
    router.push("/auth");
  }

  const mlReady = mlHealth?.status === "ok";
  const dotColor = !isOnline || !dbConnected ? "bg-red-400" : mlReady ? "bg-emerald-400" : "bg-amber-400";
  const statusTooltip = !isOnline
    ? `Offline mode active${offlineCount ? ` · ${offlineCount} queued` : ""}`
    : !dbConnected
      ? "Database connection unavailable"
      : `${mlReady ? "All clinical services ready" : mlChecking ? "Risk scoring warming up" : "Risk scoring in standby"}${
          lastSyncedAt ? ` · Last synced ${lastSyncedAt}` : ""
        }`;

  function NavItems() {
    return (
      <>
        <div className="px-5 h-16 border-b border-slate-800/80 flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-teal-400 flex items-center justify-center shrink-0 shadow-lg shadow-teal-500/20">
            <Activity size={18} color="white" />
          </div>
          <div>
            <div className="font-bold text-white text-sm tracking-tight">CNIT Portal</div>
            <div className="text-[11px] text-teal-400 font-mono">Karnataka WCD Dept.</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider px-3 mb-2">
                {group.title}
              </div>
              <div className="space-y-1">
                {group.items.map(({ href, icon: Icon, label }) => {
                  const active =
                    pathname === href ||
                    (href !== "/dashboard" && pathname.startsWith(href));
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setOpen(false)}
                      className={`nav-item flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] ${
                        active
                          ? "active font-semibold text-teal-300"
                          : "font-normal text-slate-400"
                      }`}
                    >
                      <Icon size={16} />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-3 py-3 border-t border-slate-800/80 space-y-2">
          {offlineCount > 0 && (
            <button
              type="button"
              onClick={() => void handleFlushQueue()}
              disabled={!isOnline || syncingQueue}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[11px] bg-amber-500/10 border border-amber-500/25 text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <RefreshCw size={13} className={syncingQueue ? "animate-spin" : ""} />
                {syncingQueue ? "Syncing..." : `${offlineCount} Offline Queued`}
              </span>
              {isOnline && <span className="underline">Sync</span>}
            </button>
          )}

          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-red-300 hover:bg-red-500/10 transition-colors"
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#0b1220] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="desktop-sidebar w-64 bg-slate-950/95 border-r border-slate-800/80 flex flex-col h-screen shrink-0">
        <NavItems />
      </aside>

      {/* Mobile Drawer Sidebar */}
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-slate-950 border-r border-slate-800 flex flex-col h-screen">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X size={20} />
            </button>
            <NavItems />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Clean Single-Row 64px Header */}
        <header className="h-16 px-4 lg:px-6 border-b border-slate-800/80 flex items-center justify-between gap-2 bg-slate-950/85 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open navigation menu"
              className="mobile-menu-btn p-2 rounded-lg text-slate-300 hover:bg-slate-800 border border-slate-800 shrink-0"
            >
              <Menu size={18} />
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <select
                id="global-district-filter"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                aria-label="Filter portal by District"
                className="bg-transparent text-xs font-medium text-slate-200 focus:outline-none cursor-pointer max-w-[140px] sm:max-w-[170px] truncate"
              >
                <option value="All" className="bg-slate-900">
                  All Districts (Statewide)
                </option>
                {districts.map((d) => (
                  <option key={d} value={d} className="bg-slate-900">
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div
              className="hidden md:flex items-center rounded-lg bg-slate-900 border border-slate-800 p-0.5 shrink-0"
              role="group"
              aria-label="Age group filter"
            >
              {AGE_COHORTS.map((band) => (
                <button
                  key={band}
                  type="button"
                  onClick={() => setAgeBand(band)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                    ageBand === band
                      ? "bg-teal-500/20 text-teal-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {band === "All" ? "All Ages" : band}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open Child ID or navigation quick search"
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden lg:inline whitespace-nowrap">Search Child / Jump</span>
              <kbd className="hidden xl:inline px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-slate-400 font-mono">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Compact Single-Row Status Dot + Profile */}
          <div className="flex items-center gap-2.5 shrink-0">
            {(!isOnline || offlineCount > 0) && (
              <button
                type="button"
                onClick={() => isOnline && void handleFlushQueue()}
                title={
                  isOnline
                    ? `Sync ${offlineCount} offline field records now`
                    : "Offline field capture mode active"
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border bg-amber-500/10 border-amber-500/30 text-amber-200 whitespace-nowrap"
              >
                <WifiOff className="w-3 h-3" />
                <span>
                  {!isOnline ? "Offline" : `${offlineCount} Pending`}
                </span>
              </button>
            )}

            <div
              title={statusTooltip}
              aria-label={statusTooltip}
              className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-slate-900/80 border border-slate-800 text-[11px] text-slate-400 cursor-help shrink-0"
            >
              <span className={`w-2 h-2 rounded-full ${dotColor}`} />
              <span className="hidden xl:inline whitespace-nowrap">
                {lastSyncedAt ? `Synced ${lastSyncedAt}` : "Status"}
              </span>
            </div>

            <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-900/90 border border-slate-800 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-teal-600 to-teal-400 flex items-center justify-center text-white font-bold text-xs shrink-0">
                {user?.name ? user.name[0].toUpperCase() : "A"}
              </div>
              <div className="hidden sm:block leading-tight max-w-[145px]">
                <div className="text-xs font-semibold text-white truncate">
                  {user?.name || "Portal User"}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  {user?.email || "Administrator"}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">{children}</main>

        <footer className="px-6 py-2.5 border-t border-slate-800/70 text-[11px] text-slate-500 flex items-center justify-between shrink-0">
          <span>
            Karnataka Child Nutrition Intelligence &amp; Tracking Portal · WCD Dept.
          </span>
          <span className="hidden sm:inline">
            Integrated Child Development Services (ICDS) · Clinical Surveillance
          </span>
        </footer>
      </div>

      <Child360Drawer />
      <CommandPalette />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardProvider>
      <DashboardShell>{children}</DashboardShell>
    </DashboardProvider>
  );
}
