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
  Bell,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  HeartHandshake,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { checkHealth } from "@/lib/ml-api";
import { AGE_COHORTS } from "@/lib/constants";
import {
  clearOfflineQueue,
  getOfflineQueueCount,
  OFFLINE_QUEUE_EVENT,
} from "@/lib/offline-queue";
import { fetchOverviewMetrics, syncOfflineCaptures } from "@/lib/supabase-data";
import {
  DashboardProvider,
  useDashboardContext,
} from "@/components/dashboard/DashboardContext";
import { Child360Drawer } from "@/components/dashboard/Child360Drawer";
import { CommandPalette } from "@/components/dashboard/CommandPalette";

const NAV_GROUPS = [
  {
    title: "Main",
    items: [
      { href: "/dashboard", icon: Activity, label: "Overview" },
      { href: "/dashboard/records", icon: Users, label: "All Children" },
    ],
  },
  {
    title: "Daily Work",
    items: [
      { href: "/dashboard/risk", icon: AlertTriangle, label: "Check Child Health" },
      { href: "/dashboard/deficiency", icon: Microscope, label: "Deficiencies" },
      { href: "/dashboard/schemes", icon: Gift, label: "Govt. Schemes" },
    ],
  },
  {
    title: "Reports & Settings",
    items: [
      { href: "/dashboard/insights", icon: Brain, label: "AI Summary" },
      { href: "/dashboard/forecast", icon: TrendingUp, label: "6-Month Outlook" },
      { href: "/dashboard/admin", icon: Settings, label: "Admin & Settings" },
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
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(false);
  const [user, setUser] = useState<{ email?: string; name?: string } | null>(null);
  const [dbConnected, setDbConnected] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [isOnline, setIsOnline] = useState(true);
  const [offlineCount, setOfflineCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const { data: overviewData } = useQuery({
    queryKey: ["overview", district, ageBand],
    queryFn: () => fetchOverviewMetrics(district, ageBand),
    staleTime: 60 * 1000,
  });
  const totalCohort = overviewData?.summary?.total ?? 0;
  const healthyPct = totalCohort
    ? (((overviewData?.summary?.low ?? 0) / totalCohort) * 100).toFixed(1)
    : "—";
  const highAwaiting = Math.max(
    0,
    (overviewData?.summary?.high ?? 0) - (overviewData?.summary?.high_risk_intervened ?? 0)
  );

  const { data: mlHealth, isFetching: mlChecking } = useQuery({
    queryKey: ["ml-health"],
    queryFn: checkHealth,
    staleTime: 60 * 1000,
    retry: 3,
    retryDelay: 5000,
    refetchInterval: (query) =>
      query.state.data?.status === "ok" ? 120 * 1000 : 12 * 1000,
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cnit-theme");
      const isDark = saved === "dark";
      setDark(isDark);
      document.documentElement.classList.toggle("dark", isDark);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem("cnit-theme", next ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  }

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
    queryClient.clear();
    await clearOfflineQueue().catch(() => {});
    if (typeof caches !== "undefined") {
      const keys = await caches.keys().catch(() => [] as string[]);
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
    }
    router.push("/auth");
  }

  const mlReady = mlHealth?.status === "ok";
  const dotColor =
    !isOnline || !dbConnected ? "bg-[#A8432E]" : mlReady ? "bg-[#226048]" : "bg-[#A67B44]";
  const statusTooltip = !isOnline
    ? `Offline mode active${offlineCount ? ` · ${offlineCount} queued` : ""}`
    : !dbConnected
      ? "Database connection unavailable"
      : `${mlReady ? "All clinical services ready" : mlChecking ? "Risk scoring warming up" : "Risk scoring in standby"}${
          lastSyncedAt ? ` · Last synced ${lastSyncedAt}` : ""
        }`;

  function NavItems({ isRail = false }: { isRail?: boolean }) {
    return (
      <>
        <div
          className={`h-16 border-b flex items-center shrink-0 ${
            isRail ? "justify-center px-2" : "justify-between px-5"
          }`}
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#EDE3D4] dark:bg-[#2A201B] border border-[#DFD2C0] dark:border-[#C89B62]/25 flex items-center justify-center shrink-0">
              <HeartHandshake size={18} className="text-[#845E2C] dark:text-[#C89B62]" />
            </div>
            {!isRail && (
              <div className="min-w-0">
                <div
                  className="font-display font-semibold text-[18px] leading-tight tracking-tight truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  CNIT Portal
                </div>
                <div
                  className="text-[9.5px] font-semibold uppercase tracking-[0.14em] truncate"
                  style={{ color: "var(--accent-primary)" }}
                >
                  Karnataka WCD Dept.
                </div>
              </div>
            )}
          </div>
          {!isRail && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[#75675C] hover:text-[#231812] hover:bg-[#E9DEC9]/70 dark:text-[#A69584] dark:hover:text-[#F7F1E7] dark:hover:bg-[#2A201B] transition-colors"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 py-2.5 overflow-y-auto space-y-3">
          {isRail && (
            <div className="flex justify-center mb-1">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand sidebar"
                className="p-2 rounded-lg text-[#75675C] hover:text-[#231812] hover:bg-[#E9DEC9]/70 dark:text-[#A69584] dark:hover:text-[#F7F1E7] dark:hover:bg-[#2A201B] transition-colors"
              >
                <PanelLeftOpen size={16} />
              </button>
            </div>
          )}

          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!isRail && (
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.14em] px-3 mb-1"
                  style={{ color: "var(--text-muted)" }}
                >
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map(({ href, icon: Icon, label }) => {
                  const active =
                    pathname === href ||
                    (href !== "/dashboard" && pathname.startsWith(href));
                  return (
                    <Link
                      key={href}
                      href={href}
                      title={isRail ? label : undefined}
                      onClick={() => setOpen(false)}
                      className={`nav-item flex items-center rounded-xl text-[13px] ${
                        isRail ? "justify-center p-2" : "gap-3 px-3 py-1.5"
                      } ${active ? "active" : ""}`}
                    >
                      <Icon
                        size={17}
                        className={`shrink-0 ${
                          active ? "text-[#845E2C] dark:text-[#C89B62]" : ""
                        }`}
                      />
                      {!isRail && <span className="truncate">{label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div
          className="px-3 py-2.5 border-t space-y-2 shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {!isRail && (
            <div className="rounded-xl px-3.5 py-2 bg-[#FAF6EE] dark:bg-[#241C17] border border-[#E4DACB] dark:border-[#C89B62]/20">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#75675C] dark:text-[#A69584]">
                <span className="w-2 h-2 rounded-full bg-[#226048] dark:bg-[#52A480]" />
                Healthy Cohort
              </div>
              <div className="font-display text-lg font-semibold text-[#231812] dark:text-[#F7F1E7] mt-0.5 tabular-nums">
                {healthyPct}% <span className="font-sans text-xs font-normal text-[#54463C] dark:text-[#D9CCBD]">On Track</span>
              </div>
            </div>
          )}

          {offlineCount > 0 && (
            <button
              type="button"
              onClick={() => void handleFlushQueue()}
              disabled={!isOnline || syncingQueue}
              className={`w-full flex items-center rounded-xl text-[11px] bg-[#EDE3D4] dark:bg-[#C89B62]/15 border border-[#D4C3AA] dark:border-[#C89B62]/30 text-[#5C3D18] dark:text-[#E0B77C] disabled:opacity-60 ${
                isRail ? "justify-center p-2" : "justify-between px-3 py-2"
              }`}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <RefreshCw size={13} className={syncingQueue ? "animate-spin" : ""} />
                {!isRail && (syncingQueue ? "Syncing..." : `${offlineCount} Offline Queued`)}
              </span>
              {!isRail && isOnline && <span className="underline">Sync</span>}
            </button>
          )}

          <button
            type="button"
            onClick={signOut}
            title={isRail ? "Sign Out" : undefined}
            className={`w-full flex items-center rounded-xl text-xs font-medium text-[#75675C] hover:text-[#A8432E] hover:bg-[#A8432E]/10 dark:text-[#A69584] dark:hover:text-[#E68C78] dark:hover:bg-[#A8432E]/15 transition-colors ${
              isRail ? "justify-center p-2.5" : "gap-2.5 px-3 py-2"
            }`}
          >
            <LogOut size={15} />
            {!isRail && <span>Sign Out</span>}
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      className="cnit-shell flex h-screen overflow-hidden"
      style={{ background: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`desktop-sidebar border-r flex flex-col h-screen shrink-0 transition-all duration-200 ${
          collapsed ? "w-[74px]" : "w-64"
        }`}
        style={{
          background: "var(--bg-sidebar)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <NavItems isRail={collapsed} />
      </aside>

      {/* Mobile Drawer Sidebar */}
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <aside
            className="relative z-10 w-64 border-r flex flex-col h-screen shadow-2xl"
            style={{
              background: "var(--bg-sidebar)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white"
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
        {/* Crisp Single-Row 64px Header */}
        <header
          className="h-16 px-4 lg:px-6 border-b flex items-center justify-between gap-2 shrink-0"
          style={{
            background: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open navigation menu"
              className="mobile-menu-btn p-2 rounded-xl border border-[#E4DACB] dark:border-[#C89B62]/25 bg-[#F4EFE6] dark:bg-[#2A201B] text-[#231812] dark:text-[#F7F1E7] shrink-0"
            >
              <Menu size={18} />
            </button>

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-[#845E2C] dark:text-[#C89B62] shrink-0" />
              <select
                id="global-district-filter"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                aria-label="Filter portal by District"
                className="bg-transparent text-xs font-medium text-[#231812] dark:text-[#F7F1E7] focus:outline-none cursor-pointer max-w-[140px] sm:max-w-[175px] truncate"
              >
                <option value="All">All Districts (Statewide)</option>
                {districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div
              className="hidden md:flex items-center rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 p-0.5 shrink-0"
              role="group"
              aria-label="Age group filter"
            >
              {AGE_COHORTS.map((band) => (
                <button
                  key={band}
                  type="button"
                  onClick={() => setAgeBand(band)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-all ${
                    ageBand === band
                      ? "bg-[#231812] text-[#FBF8F3] dark:bg-[#C89B62] dark:text-[#16110E] shadow-sm"
                      : "text-[#54463C] dark:text-[#D9CCBD] hover:text-[#231812] dark:hover:text-[#F7F1E7]"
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
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] hover:bg-[#EDE3D4] dark:hover:bg-[#332721] border border-[#E4DACB] dark:border-[#C89B62]/25 text-xs text-[#54463C] dark:text-[#D9CCBD] shrink-0 transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-[#845E2C] dark:text-[#C89B62]" />
              <span className="hidden lg:inline whitespace-nowrap">Find Child</span>
              <kbd className="hidden xl:inline px-1.5 py-0.5 text-[10px] rounded bg-white dark:bg-[#1B1512] border border-[#E4DACB] dark:border-[#C89B62]/25 text-[#75675C] dark:text-[#A69584] font-mono">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(!isOnline || offlineCount > 0) && (
              <button
                type="button"
                onClick={() => isOnline && void handleFlushQueue()}
                title={
                  isOnline
                    ? `Sync ${offlineCount} offline field records now`
                    : "Offline field capture mode active"
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border bg-[#EDE3D4] dark:bg-[#C89B62]/15 border-[#D4C3AA] dark:border-[#C89B62]/30 text-[#5C3D18] dark:text-[#E0B77C] whitespace-nowrap"
              >
                <WifiOff className="w-3 h-3" />
                <span>{!isOnline ? "Offline" : `${offlineCount} Pending`}</span>
              </button>
            )}

            <div
              title={statusTooltip}
              aria-label={statusTooltip}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 text-[11px] font-medium text-[#226048] dark:text-[#D9CCBD] cursor-help shrink-0"
            >
              <span className={`w-2 h-2 rounded-full ${dotColor}`} />
              <span className="hidden xl:inline whitespace-nowrap">
                {lastSyncedAt ? `Synced ${lastSyncedAt}` : "Synced"}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="p-2 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 text-[#54463C] dark:text-[#C89B62] hover:bg-[#EDE3D4] dark:hover:bg-[#332721] transition-colors"
            >
              {dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              type="button"
              onClick={() => router.push("/dashboard/records?risk=High")}
              aria-label={`${highAwaiting} High-Risk children awaiting care`}
              title={`${highAwaiting} High-Risk children awaiting care`}
              className="relative p-2 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 text-[#54463C] dark:text-[#D9CCBD] hover:bg-[#EDE3D4] dark:hover:bg-[#332721] transition-colors"
            >
              <Bell size={15} />
              {highAwaiting > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#A8432E] text-[#FBF8F3] text-[9px] font-bold flex items-center justify-center preserve-white">
                  {highAwaiting > 99 ? "99+" : highAwaiting}
                </span>
              )}
            </button>

            <div className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-[#F4EFE6] dark:bg-[#2A201B] border border-[#E4DACB] dark:border-[#C89B62]/25 shrink-0">
              <div className="w-7 h-7 rounded-full bg-[#231812] dark:bg-[#C89B62] flex items-center justify-center text-[#FBF8F3] dark:text-[#16110E] font-semibold text-xs shrink-0 preserve-white">
                {user?.name ? user.name[0].toUpperCase() : "A"}
              </div>
              <div className="hidden sm:block leading-tight max-w-[130px]">
                <div
                  className="text-xs font-medium truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  {user?.name || "Portal User"}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">{children}</main>

        <footer
          className="px-6 py-2.5 border-t text-[11px] flex items-center justify-between shrink-0"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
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
