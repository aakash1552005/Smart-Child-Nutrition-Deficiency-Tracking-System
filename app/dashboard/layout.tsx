"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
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
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import { checkHealth } from "@/lib/ml-api";
import { AGE_COHORTS } from "@/lib/constants";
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
  const { district, setDistrict, ageBand, setAgeBand, districts, setCmdOpen } =
    useDashboardContext();

  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState({ total: 0, high: 0 });
  const [user, setUser] = useState<{ email?: string; name?: string } | null>(null);
  const [dbConnected, setDbConnected] = useState(true);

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
    const supabase = createClient();
    async function checkAuthAndLoadData() {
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

        const [totalRes, highRes] = await Promise.all([
          supabase.from("child_records").select("*", { count: "exact", head: true }),
          supabase
            .from("child_records")
            .select("*", { count: "exact", head: true })
            .ilike("risk_label", "%high%"),
        ]);
        if (totalRes.error) {
          setDbConnected(false);
          setStats({ total: 0, high: 0 });
          return;
        }
        setDbConnected(true);
        setStats({
          total: totalRes.count ?? 0,
          high: highRes.count ?? 0,
        });
      } catch {
        router.push("/auth");
      }
    }
    checkAuthAndLoadData();
  }, [router]);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut().catch(() => {});
    router.push("/auth");
  }

  function NavItems() {
    return (
      <>
        <div className="px-5 py-5 border-b border-slate-800/80 flex items-center gap-3">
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

        <div className="px-3 py-3 border-t border-slate-800/80">
          <div className="rounded-xl bg-teal-500/5 border border-teal-500/15 p-3 mb-2">
            <div className="text-[10px] text-slate-400 font-semibold uppercase mb-1.5">
              Statewide Queue
            </div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-400">Total Records</span>
              <span className="text-teal-400 font-bold tabular-nums">
                {stats.total.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">High Risk</span>
              <span className="text-red-400 font-bold tabular-nums">{stats.high}</span>
            </div>
          </div>

          <button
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
        <header className="px-4 md:px-6 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 bg-slate-950/80 backdrop-blur-md shrink-0">
          {/* Left: Mobile Trigger + Global Context Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setOpen(true)}
              aria-label="Open navigation menu"
              className="mobile-menu-btn p-2 rounded-lg text-slate-300 hover:bg-slate-800 border border-slate-800"
            >
              <Menu size={18} />
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800">
              <MapPin className="w-3.5 h-3.5 text-teal-400" />
              <select
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                aria-label="Filter by District"
                className="bg-transparent text-xs font-medium text-slate-200 focus:outline-none cursor-pointer"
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

            <div className="hidden sm:flex items-center rounded-lg bg-slate-900 border border-slate-800 p-0.5">
              {AGE_COHORTS.map((band) => (
                <button
                  key={band}
                  type="button"
                  onClick={() => setAgeBand(band)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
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
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400"
            >
              <Search className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden md:inline">Search Child ID / Jump</span>
              <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-slate-400 font-mono">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Right: Telemetry Pills & User Badge */}
          <div className="flex items-center gap-3">
            <div className="hidden lg:flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
                  dbConnected
                    ? "bg-teal-500/10 border-teal-500/25 text-teal-300"
                    : "bg-red-500/10 border-red-500/25 text-red-300"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    dbConnected ? "bg-teal-400 live-dot" : "bg-red-400"
                  }`}
                />
                {dbConnected ? "DB LIVE" : "DB OFFLINE"}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
                  mlHealth?.status === "ok"
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                    : "bg-amber-500/10 border-amber-500/25 text-amber-300"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    mlHealth?.status === "ok" ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {mlHealth?.status === "ok"
                  ? "ML READY"
                  : mlChecking
                    ? "ML WAKING"
                    : "ML SLEEPING"}
              </span>
            </div>

            <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-teal-600 to-teal-400 flex items-center justify-center text-white font-bold text-xs">
                {user?.name ? user.name[0].toUpperCase() : "A"}
              </div>
              <div className="hidden sm:block">
                <div className="text-xs font-semibold text-white leading-tight">
                  {user?.name || "Portal User"}
                </div>
                <div className="text-[10px] text-slate-400 leading-tight">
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
          <span className="hidden sm:inline font-mono">
            FastAPI WHO-LMS v2.0 · RLS Protected
          </span>
        </footer>
      </div>

      <Child360Drawer />
      <CommandPalette />
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardProvider>
      <DashboardShell>{children}</DashboardShell>
    </DashboardProvider>
  );
}
