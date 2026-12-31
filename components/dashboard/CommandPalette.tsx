"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, MapPin, ArrowRight, User, X } from "lucide-react";
import { useDashboardContext } from "@/components/dashboard/DashboardContext";
import { fetchChildRecords } from "@/lib/supabase-data";

const QUICK_ROUTES = [
  { label: "Executive Overview", href: "/dashboard" },
  { label: "Child Health Records", href: "/dashboard/records" },
  { label: "ML Risk & WHO Assessment", href: "/dashboard/risk" },
  { label: "Deficiency Detection Matrix", href: "/dashboard/deficiency" },
  { label: "Welfare Schemes & Outreach", href: "/dashboard/schemes" },
  { label: "AI Insights & XAI Telemetry", href: "/dashboard/insights" },
  { label: "6-Month Forecast & Simulator", href: "/dashboard/forecast" },
  { label: "Admin Panel & Audit Logs", href: "/dashboard/admin" },
];

export function CommandPalette() {
  const { cmdOpen, setCmdOpen, districts, setDistrict, openChildDrawer } = useDashboardContext();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<any[]>([]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen(!cmdOpen);
      } else if (e.key === "Escape" && cmdOpen) {
        setCmdOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdOpen, setCmdOpen]);

  useEffect(() => {
    if (!cmdOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const { data } = await fetchChildRecords({ search: trimmed, limit: 6 });
        setMatches(data);
      } catch {
        setMatches([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query, cmdOpen]);

  if (!cmdOpen) return null;

  const q = query.trim().toLowerCase();
  const filteredRoutes = QUICK_ROUTES.filter((r) => !q || r.label.toLowerCase().includes(q));
  const filteredDistricts = districts.filter((d) => !q || d.toLowerCase().includes(q));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/65 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={() => setCmdOpen(false)} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#0d1628] border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-teal-400 shrink-0" />
          <input
            id="command-palette-search"
            aria-label="Search Child ID, District, or Page"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Child ID (KA...), District, or Page..."
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Close quick search"
            onClick={() => setCmdOpen(false)}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-4">
          {matches.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Child Records (Open Child 360°)
              </div>
              {matches.map((child) => (
                <button
                  key={child.child_id}
                  type="button"
                  onClick={() => {
                    openChildDrawer(child);
                    setCmdOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-slate-800/80 text-xs"
                >
                  <span className="flex items-center gap-2 text-white font-mono">
                    <User className="w-3.5 h-3.5 text-teal-400" />
                    {child.child_id}
                    <span className="text-slate-400 font-sans">
                      · {child.age_months}m · {child.district}
                    </span>
                  </span>
                  <span className="text-slate-400">{child.risk_label}</span>
                </button>
              ))}
            </div>
          )}

          {filteredDistricts.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Switch Global District Context
              </div>
              <div className="flex flex-wrap gap-1.5 px-2">
                {filteredDistricts.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setDistrict(d);
                      setCmdOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/70 hover:bg-teal-500/20 hover:text-teal-300 text-xs text-slate-300"
                  >
                    <MapPin className="w-3 h-3" />
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Navigate Portal
            </div>
            {filteredRoutes.map((route) => (
              <button
                key={route.href}
                type="button"
                onClick={() => {
                  router.push(route.href);
                  setCmdOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-slate-800/80 text-xs text-slate-200"
              >
                <span>{route.label}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
